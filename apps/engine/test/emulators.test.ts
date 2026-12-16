import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { GoogleCall } from '../src/cloudAccounts';
import { Refusal } from '../src/connections';
import { createEmulator, EMULATOR, type EmulatorDeps, type EmulatorStore, endEmulator, sweepEmulators } from '../src/emulators';

const RUN = '40000000-0000-0000-0000-000000000001';
const OTHER = '40000000-0000-0000-0000-000000000002';
const START = new Date('2026-12-17T10:00:00Z');
const minutes = (n: number) => n * 60_000;

/** Compute Engine and the table, in memory: the machines there are, and what each run was given. */
function world(opts: { full?: string[]; createFails?: string; refuses?: boolean; deleteFails?: boolean; listFails?: boolean } = {}) {
  let now = START;
  let n = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vms = new Map<string, { zone: string; body: Record<string, any> }>();
  const rows = new Map<string, { runId: string; createdAt: string; renewedAt: string; endedAt: string | null; maxSeconds: number }>();
  const running = new Set([RUN, OTHER]);
  const errors = new Map<string, string>();
  const tried: string[] = [];
  const o = { ...opts };
  const call: GoogleCall = async (method, url, body) => {
    const u = new URL(url);
    expect(u.pathname).toMatch(/^\/compute\/v1\/projects\/emulators-test\//);
    const [, zone, kind, name] = u.pathname.match(/zones\/([^/]+)\/(instances|operations)(?:\/(.+))?$/) ?? [];
    if (u.pathname.endsWith('/aggregated/instances')) {
      if (o.listFails) return { status: 503, data: {} };
      expect(u.searchParams.get('filter')).toBe('labels.ghostaff-emulator=run');
      // One machine a page, so the list goes on.
      const all = [...vms].filter(([, v]) => v.body.labels['ghostaff-emulator'] === 'run');
      const at = Number(u.searchParams.get('pageToken') ?? 0);
      const vm = all[at];
      const items = { 'zones/empty': { warning: {} }, ...(vm ? { [`zones/${vm[1].zone}`]: { instances: [{ name: vm[0] }] } } : {}) };
      return { status: 200, data: { items, ...(at + 1 < all.length ? { nextPageToken: String(at + 1) } : {}) } };
    }
    if (method === 'POST' && kind === 'instances') {
      tried.push(zone!);
      if (o.refuses) return { status: 403, data: {} };
      const b = body as { name: string };
      const full = o.full?.includes(zone!);
      const code = full ? 'ZONE_RESOURCE_POOL_EXHAUSTED' : o.createFails;
      if (code) errors.set(b.name, code);
      // A failure other than a full zone may still leave the machine there.
      if (!full) vms.set(b.name, { zone: zone!, body: b });
      return { status: 200, data: { name: b.name, status: 'RUNNING' } };
    }
    if (kind === 'operations') {
      const code = errors.get(name!);
      errors.delete(name!);
      return { status: 200, data: { name, status: 'DONE', ...(code ? { error: { errors: [{ code }] } } : {}) } };
    }
    if (method === 'GET') {
      return vms.has(name!) ? { status: 200, data: { name, networkInterfaces: [{ networkIP: '10.64.0.7' }] } } : { status: 404, data: {} };
    }
    if (o.deleteFails) return { status: 500, data: {} };
    return vms.get(name!)?.zone === zone && vms.delete(name!) ? { status: 200, data: {} } : { status: 404, data: {} };
  };
  const store: EmulatorStore = {
    take: async (runId) => {
      const id = `machine-${++n}`;
      rows.set(id, { runId, createdAt: now.toISOString(), renewedAt: now.toISOString(), endedAt: null, maxSeconds: 7200 });
      return { id, runId, maxSeconds: 7200, createdAt: now.toISOString() };
    },
    renew: async (runId, at) => {
      const mine = [...rows.values()].filter((r) => r.runId === runId && !r.endedAt);
      for (const r of mine) r.renewedAt = at.toISOString();
      return mine.length > 0;
    },
    open: async () => [...rows].filter(([, r]) => !r.endedAt).map(([id, r]) => ({ id, ...r, running: running.has(r.runId) })),
    openOf: async (runId) => [...rows].filter(([, r]) => !r.endedAt && r.runId === runId).map(([id]) => id),
    end: async (id, at) => void (rows.get(id)!.endedAt ??= at.toISOString()),
  };
  const deps: EmulatorDeps = { store, call, project: 'emulators-test', region: 'europe-west1', zones: ['z-b', 'z-c'], sleep: async () => {}, now: () => now };
  return {
    deps,
    vms,
    rows,
    running,
    tried,
    o,
    later: (ms: number) => void (now = new Date(now.getTime() + ms)),
    open: () => [...rows.values()].filter((r) => !r.endedAt).length,
  };
}

describe('a machine for a run', () => {
  it('is created closed to the world, with nobody’s identity, and with its own end', async () => {
    const w = world();
    const given = await createEmulator(w.deps, RUN);
    expect(given).toMatchObject({ address: '10.64.0.7', endsAt: '2026-12-17T12:00:00.000Z' });
    expect(Buffer.from(given.secret, 'base64url')).toHaveLength(32);

    const body = w.vms.get('emulator-machine-1')!.body;
    // Google deletes it by itself, whatever happens to us.
    expect(body.scheduling).toMatchObject({ maxRunDuration: { seconds: '7200' }, instanceTerminationAction: 'DELETE' });
    expect(body.disks).toHaveLength(1);
    expect(body.disks[0]).toMatchObject({
      boot: true,
      autoDelete: true,
      initializeParams: { sourceImage: 'projects/emulators-test/global/images/family/android-emulator' },
    });
    // No accessConfigs: no public address.
    expect(body.networkInterfaces).toEqual([{ subnetwork: 'projects/emulators-test/regions/europe-west1/subnetworks/emulators' }]);
    expect(body).not.toHaveProperty('serviceAccounts');
    expect(body.advancedMachineFeatures).toEqual({ enableNestedVirtualization: true });
    expect(body.machineType).toBe('zones/z-b/machineTypes/n2-standard-8');
    expect(body.metadata.items).toContainEqual({ key: 'emulator-secret', value: given.secret });
    // The secret goes nowhere else.
    expect(JSON.stringify([...w.rows])).not.toContain(given.secret);
  });

  it('is looked for in the next zone when one is full, and refused when all are', async () => {
    const w = world({ full: ['z-b'] });
    await createEmulator(w.deps, RUN);
    expect(w.tried).toEqual(['z-b', 'z-c']);
    expect(w.vms.get('emulator-machine-1')!.zone).toBe('z-c');

    const none = world({ full: ['z-b', 'z-c'] });
    await expect(createEmulator(none.deps, RUN)).rejects.toMatchObject({ status: 503, code: 'no_emulator' });
    expect(none.open()).toBe(0);
  });

  it('one that fails half-way leaves no machine and no row, and only a full zone is tried again elsewhere', async () => {
    for (const bad of [{ createFails: 'QUOTA_EXCEEDED' }, { refuses: true }]) {
      const w = world(bad);
      await expect(createEmulator(w.deps, RUN)).rejects.toBeInstanceOf(Refusal);
      expect(w.tried).toEqual(['z-b']);
      expect(w.vms.size).toBe(0);
      expect(w.open()).toBe(0);
    }
  });

  it('one that fails and cannot be deleted then is deleted by the tick', async () => {
    const w = world({ createFails: 'INTERNAL_ERROR', deleteFails: true });
    await expect(createEmulator(w.deps, RUN)).rejects.toMatchObject({ code: 'no_emulator' });
    expect(w.vms.size).toBe(1);
    // The run goes on and may ask for another.
    expect(w.open()).toBe(0);
    w.o.deleteFails = false;
    expect(await sweepEmulators(w.deps)).toBe(1);
    expect(w.vms.size).toBe(0);
  });
});

describe('the image the machines start from', () => {
  it('is built on the same machine as they are, or its saved phone would not resume', () => {
    const script = readFileSync(new URL('../../../scripts/build-emulator-image.sh', import.meta.url), 'utf8');
    const value = (name: string) => script.match(new RegExp(`^${name}="?([^"\\n]+)"?$`, 'm'))?.[1];
    expect(value('MACHINE_TYPE')).toBe(EMULATOR.machineType);
    expect(value('MIN_CPU_PLATFORM')).toBe(EMULATOR.minCpuPlatform);
    expect(value('DISK_GB')).toBe(String(EMULATOR.diskGb));
    expect(value('FAMILY')).toBe(EMULATOR.imageFamily);
  });
});

describe('the run’s end', () => {
  it('deletes its machine and no other run’s', async () => {
    const w = world();
    await createEmulator(w.deps, RUN);
    await createEmulator(w.deps, OTHER);
    await endEmulator(w.deps, RUN);
    expect([...w.vms.keys()]).toEqual(['emulator-machine-2']);
    expect(w.rows.get('machine-1')!.endedAt).not.toBeNull();
    expect(w.rows.get('machine-2')!.endedAt).toBeNull();
  });

  it('leaves to the tick a machine it could not delete or find, even if the run has already resumed', async () => {
    for (const [bad, says] of [['deleteFails', '500'], ['listFails', '503']] as const) {
      const w = world();
      await createEmulator(w.deps, RUN);
      w.o[bad] = true;
      await expect(endEmulator(w.deps, RUN)).rejects.toThrow(says);
      expect(w.open()).toBe(0);
      w.o[bad] = false;
      expect(await sweepEmulators(w.deps)).toBe(1);
      expect(w.vms.size).toBe(0);
    }
  });
});

describe('the tick', () => {
  it('sweeps them, after closing the runs that died', () => {
    const server = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
    expect(server).toMatch(/\n\s+expired: \{[^\n]*expireRuns[\s\S]*\n\s+emulatorsSwept: \{[^\n]*sweepEmulators\(emulators\)/);
  });

  it('tries again a machine it could not delete', async () => {
    const w = world();
    await createEmulator(w.deps, RUN);
    w.running.delete(RUN);
    w.o.deleteFails = true;
    expect(await sweepEmulators(w.deps)).toBe(0);
    expect(w.open()).toBe(1);
    w.o.deleteFails = false;
    expect(await sweepEmulators(w.deps)).toBe(1);
    expect(w.open()).toBe(0);
  });

  it('leaves the machine of a run that renews it', async () => {
    const w = world();
    await createEmulator(w.deps, RUN);
    for (let i = 0; i < 6; i++) {
      w.later(minutes(10));
      await w.deps.store.renew(RUN, w.deps.now!());
      expect(await sweepEmulators(w.deps)).toBe(0);
    }
    expect(w.vms.size).toBe(1);
    expect(w.open()).toBe(1);
  });

  it('deletes the machine of a killed run, silent past its time, with the run still «running»', async () => {
    const w = world();
    await createEmulator(w.deps, RUN);
    w.later(EMULATOR.silentMs - 1);
    expect(await sweepEmulators(w.deps)).toBe(0);
    w.later(1);
    expect(await sweepEmulators(w.deps)).toBe(1);
    expect(w.vms.size).toBe(0);
    expect(w.open()).toBe(0);
  });

  it('deletes the machine of a run that is over, and one nobody has a row for, on any page of the list', async () => {
    const w = world();
    await createEmulator(w.deps, RUN);
    await createEmulator(w.deps, OTHER);
    w.vms.set('emulator-unknown', { zone: 'z-c', body: { labels: { 'ghostaff-emulator': 'run' } } });
    w.running.delete(OTHER);
    expect(await sweepEmulators(w.deps)).toBe(2);
    expect([...w.vms.keys()]).toEqual(['emulator-machine-1']);
  });

  it('does not touch a machine that is not a run’s, such as the one that builds the image', async () => {
    const w = world();
    w.vms.set('build-android-emulator', { zone: 'z-b', body: { labels: { 'ghostaff-emulator': 'build' } } });
    expect(await sweepEmulators(w.deps)).toBe(0);
    expect(w.vms.size).toBe(1);
  });

  it('closes the row of a machine Google deleted at its time, but not of one on its way', async () => {
    const w = world();
    await w.deps.store.take(RUN);
    // Its creation may go through three zones.
    w.later(minutes(14));
    expect(await sweepEmulators(w.deps)).toBe(0);
    expect(w.open()).toBe(1);
    w.later(minutes(1));
    await w.deps.store.renew(RUN, w.deps.now!());
    expect(await sweepEmulators(w.deps)).toBe(0);
    expect(w.open()).toBe(0);
  });

  it('closes no row when Google does not say what is there', async () => {
    const w = world();
    await createEmulator(w.deps, RUN);
    w.running.delete(RUN);
    w.o.listFails = true;
    await expect(sweepEmulators(w.deps)).rejects.toThrow('503');
    expect(w.open()).toBe(1);
  });
});
