// An Android emulator for a run (docs/plans/ongoing/android-emulator-for-agents.md).
//
// The engine creates a temporary Google Cloud machine for one run, from the image
// scripts/build-emulator-image.sh makes, in a project where it may do only that
// (scripts/setup-emulators.sh). No agent ever holds a Compute Engine permission: the run gets an
// address inside the network and a secret that opens that machine alone.
//
// A forgotten machine bills for ever, so each dies three ways:
// 1. the run ends (or pauses) and the engine deletes it (endEmulator);
// 2. Google deletes it itself when its time is up (scheduling.maxRunDuration);
// 3. the tick deletes every machine whose run is over or has stopped renewing it (sweepEmulators).
//
// The row is written before the machine is created, so a machine no row asks for is never one on its way.

import type { SupabaseClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import type { GoogleCall } from './cloudAccounts';
import { Refusal } from './connections';
import type { JobDeps } from './jobs';
import { log } from './log';
import { checkRunner, nonceMatches } from './runner';

export const EMULATOR = {
  /** Four vCPUs failed flows that eight pass (the plan's slice 0). */
  machineType: 'n2-standard-8',
  /** The image holds a booted emulator's memory, which resumes only on the processor it was saved on. */
  minCpuPlatform: 'Intel Ice Lake',
  imageFamily: 'android-emulator',
  diskGb: 40,
  /** The longest one lives: the longest a run may take. */
  maxSeconds: 3 * 3600,
  /** What one agent may use in a Madrid day. */
  daySeconds: 6 * 3600,
  /** A run renews its machine every few minutes; silent for this long, it was killed. */
  silentMs: 15 * 60_000,
} as const;

/** A machine given to a run (emulator_machines). */
export interface EmulatorMachine {
  id: string;
  runId: string;
  maxSeconds: number;
  createdAt: string;
}

/** One the database still counts as there, with how its run stands. */
export interface OpenMachine extends EmulatorMachine {
  renewedAt: string;
  /** The run is going: neither over nor paused at its subscription's limit. */
  running: boolean;
}

/** The `emulator_machines` table (service role only). */
export interface EmulatorStore {
  /** Notes a machine for the run; a Refusal when its agent may not have one, has one, or spent its day. */
  take(runId: string): Promise<EmulatorMachine>;
  /** The run is still there; false when it has no machine. */
  renew(runId: string, at: Date): Promise<boolean>;
  open(): Promise<OpenMachine[]>;
  /** The run's machines not yet seen gone. */
  openOf(runId: string): Promise<string[]>;
  end(machineId: string, at: Date): Promise<void>;
}

export interface EmulatorDeps {
  store: EmulatorStore;
  /** Google's API, as the engine. */
  call: GoogleCall;
  /** Where the machines live: `ghostaff-emulators-<env>`. */
  project: string;
  region: string;
  /** Tried in order: a zone can be out of machines. */
  zones: string[];
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

/** What a run is told of its machine. The secret is kept nowhere else but in the machine. */
export interface RunEmulator {
  address: string;
  secret: string;
  /** When Google deletes it. */
  endsAt: string;
}

const COMPUTE = 'https://compute.googleapis.com/compute/v1';
const LABEL = 'ghostaff-emulator';
const nameOf = (machineId: string) => `emulator-${machineId}`;
/** Its id alone: the log takes the whole name for a token and hides it. */
const idOf = (name: string) => name.replace(/^emulator-/, '');
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const nowOf = (deps: EmulatorDeps) => (deps.now ? deps.now() : new Date());

type Operation = { name?: string; status?: string; error?: { errors?: { code?: string; message?: string }[] } };
type Instance = { name: string; zone?: string; networkInterfaces?: { networkIP?: string }[] };

/** Google has none of these machines in that zone now: another may. */
class ZoneFull extends Error {}

const FULL = /^(ZONE_RESOURCE_POOL_EXHAUSTED|STOCKOUT)/;

/** Waits for a zone's operation to end; throws when it failed or takes over 80 seconds: three zones fit in Cloud Run's five minutes for a request. */
async function finished(deps: EmulatorDeps, zone: string, first: Operation): Promise<void> {
  let op = first;
  for (let i = 0; op.status !== 'DONE'; i++) {
    if (!op.name || i >= 40) throw new Error(`Compute Engine did not finish in ${zone}`);
    await (deps.sleep ?? pause)(2000);
    const res = await deps.call('GET', `${COMPUTE}/projects/${deps.project}/zones/${zone}/operations/${op.name}`);
    if (res.status !== 200) throw new Error(`the operation could not be read: ${res.status}`);
    op = res.data as Operation;
  }
  const failed = op.error?.errors?.[0];
  if (!failed) return;
  if (FULL.test(failed.code ?? '')) throw new ZoneFull(failed.code);
  throw new Error(`the machine was not created: ${failed.code ?? 'unknown'}`);
}

/** The machine as Compute Engine is asked for it: no public address, no service account, its own end. */
function machineBody(deps: EmulatorDeps, m: EmulatorMachine, zone: string, secret: string) {
  return {
    name: nameOf(m.id),
    machineType: `zones/${zone}/machineTypes/${EMULATOR.machineType}`,
    minCpuPlatform: EMULATOR.minCpuPlatform,
    labels: { [LABEL]: 'run' },
    advancedMachineFeatures: { enableNestedVirtualization: true },
    scheduling: { maxRunDuration: { seconds: String(m.maxSeconds) }, instanceTerminationAction: 'DELETE', automaticRestart: false, onHostMaintenance: 'TERMINATE' },
    disks: [
      {
        boot: true,
        autoDelete: true,
        initializeParams: {
          sourceImage: `projects/${deps.project}/global/images/family/${EMULATOR.imageFamily}`,
          diskSizeGb: String(EMULATOR.diskGb),
          diskType: `zones/${zone}/diskTypes/pd-balanced`,
        },
      },
    ],
    networkInterfaces: [{ subnetwork: `projects/${deps.project}/regions/${deps.region}/subnetworks/emulators` }],
    metadata: { items: [{ key: 'emulator-secret', value: secret }, { key: 'block-project-ssh-keys', value: 'TRUE' }] },
  };
}

async function createIn(deps: EmulatorDeps, m: EmulatorMachine, zone: string, secret: string): Promise<string> {
  const instances = `${COMPUTE}/projects/${deps.project}/zones/${zone}/instances`;
  const res = await deps.call('POST', instances, machineBody(deps, m, zone, secret));
  if (res.status !== 200) throw new Error(`Compute Engine refused the machine: ${res.status}`);
  await finished(deps, zone, res.data as Operation);
  const got = await deps.call('GET', `${instances}/${nameOf(m.id)}`);
  const address = (got.data as Instance | null)?.networkInterfaces?.[0]?.networkIP;
  if (got.status !== 200 || !address) throw new Error(`the machine has no address: ${got.status}`);
  return address;
}

/** Creates the run's machine in the first zone that has one. Whatever fails leaves none behind. */
export async function createEmulator(deps: EmulatorDeps, runId: string): Promise<RunEmulator> {
  const m = await deps.store.take(runId);
  const secret = randomBytes(32).toString('base64url');
  try {
    for (const [i, zone] of deps.zones.entries()) {
      try {
        const address = await createIn(deps, m, zone, secret);
        log.info('engine.emulator.create.succeeded', { runId, machine: m.id, zone });
        return { address, secret, endsAt: new Date(Date.parse(m.createdAt) + m.maxSeconds * 1000).toISOString() };
      } catch (e) {
        if (!(e instanceof ZoneFull) || i === deps.zones.length - 1) throw e;
        log.warn('engine.emulator.zone.full', { runId, zone });
      }
    }
    throw new Error('no zone to create it in');
  } catch (e) {
    log.error('engine.emulator.create.failed', { runId, machine: m.id, error: e });
    // It may have been created all the same.
    await endEmulator(deps, runId).catch((x) => log.error('engine.emulator.end.failed', { runId, error: x }));
    throw new Refusal(503, 'no_emulator', 'the emulator could not be started');
  }
}

/** Every machine of ours in the project, whatever its zone. Throws unless Google answered in full. */
async function machines(deps: EmulatorDeps): Promise<{ name: string; zone: string }[]> {
  const out: { name: string; zone: string }[] = [];
  let page = '';
  do {
    const q = new URLSearchParams({ filter: `labels.${LABEL}=run`, ...(page ? { pageToken: page } : {}) });
    const res = await deps.call('GET', `${COMPUTE}/projects/${deps.project}/aggregated/instances?${q}`);
    if (res.status !== 200) throw new Error(`the machines could not be listed: ${res.status}`);
    const data = res.data as { items?: Record<string, { instances?: Instance[] }>; nextPageToken?: string };
    for (const [scope, { instances = [] }] of Object.entries(data.items ?? {})) {
      for (const i of instances) out.push({ name: i.name, zone: scope.replace(/^zones\//, '') });
    }
    page = data.nextPageToken ?? '';
  } while (page);
  return out;
}

/** Asks Google to delete it; one already gone is fine. */
async function remove(deps: EmulatorDeps, m: { name: string; zone: string }): Promise<void> {
  const res = await deps.call('DELETE', `${COMPUTE}/projects/${deps.project}/zones/${m.zone}/instances/${m.name}`);
  if (res.status !== 200 && res.status !== 404) throw new Error(`the machine could not be deleted: ${res.status}`);
}

/**
 * The run ended, paused or could not get its machine: whatever it has is deleted. Its rows are closed even when that
 * fails: the tick deletes any machine with no open row, and one left open would pass for the run's when it resumes.
 */
export async function endEmulator(deps: EmulatorDeps, runId: string): Promise<void> {
  const ids = await deps.store.openOf(runId);
  if (!ids.length) return;
  try {
    const names = new Set(ids.map(nameOf));
    for (const m of (await machines(deps)).filter((x) => names.has(x.name))) await remove(deps, m);
    log.info('engine.emulator.end.succeeded', { runId });
  } finally {
    for (const id of ids) await deps.store.end(id, nowOf(deps));
  }
}

/**
 * The tick: deletes every machine whose run is over, paused, silent or unknown, and closes the rows whose machine
 * Google already deleted. How many it deleted. One that fails is logged and tried again at the next tick.
 */
export async function sweepEmulators(deps: EmulatorDeps): Promise<number> {
  // The machines first: one created between the two reads has its row in the second.
  const there = await machines(deps);
  const open = await deps.store.open();
  const now = nowOf(deps);
  const keep = new Set(open.filter((o) => o.running && now.getTime() - Date.parse(o.renewedAt) < EMULATOR.silentMs).map((o) => nameOf(o.id)));
  const failed = new Set<string>();
  let deleted = 0;
  for (const m of there) {
    if (keep.has(m.name)) continue;
    try {
      await remove(deps, m);
      deleted += 1;
      log.warn('engine.emulator.sweep.deleted', { machine: idOf(m.name) });
    } catch (e) {
      failed.add(m.name);
      log.error('engine.emulator.sweep.failed', { machine: idOf(m.name), error: e });
    }
  }
  const alive = new Set(there.map((m) => m.name));
  for (const o of open) {
    const name = nameOf(o.id);
    // Not there yet: it may be on its way, through every zone.
    const onItsWay = now.getTime() - Date.parse(o.createdAt) < EMULATOR.silentMs;
    if (failed.has(name) || (keep.has(name) && (alive.has(name) || onItsWay))) continue;
    await deps.store.end(o.id, now);
  }
  return deleted;
}

/** The run a call names, proven by its nonce, with its spec fetched and still going; a Refusal otherwise. */
async function callingRun(deps: JobDeps, caller: string | null, runId: string, body: unknown): Promise<EmulatorDeps> {
  const runner = checkRunner(deps, caller);
  const nonce = (body as { nonce?: unknown } | null)?.nonce;
  const run = /^[0-9a-f-]{36}$/i.test(runId) ? await deps.jobs.run(runId) : null;
  if (!run || !nonceMatches(nonce, run.nonceHash) || run.state !== 'running' || !run.specFetched) throw new Refusal(403, 'not_allowed', 'not this run');
  if (!runner.emulators) throw new Refusal(409, 'no_emulator', 'this environment has no emulators');
  return runner.emulators;
}

/** POST /runs/:id/emulator: a machine for this run, once; its agent must be allowed one (agents.emulator). */
export async function runEmulator(deps: JobDeps, caller: string | null, runId: string, body: unknown): Promise<RunEmulator> {
  return createEmulator(await callingRun(deps, caller, runId, body), runId);
}

/** POST /runs/:id/emulator/renew: the run is still there. Silent for EMULATOR.silentMs, it loses its machine. */
export async function renewEmulator(deps: JobDeps, caller: string | null, runId: string, body: unknown): Promise<{ ok: true }> {
  const emulators = await callingRun(deps, caller, runId, body);
  if (!(await emulators.store.renew(runId, nowOf(emulators)))) throw new Refusal(409, 'no_emulator', 'this run has no emulator');
  return { ok: true };
}

const REFUSED: Record<string, () => Refusal> = {
  emulator_not_allowed: () => new Refusal(403, 'not_allowed', 'this agent has no emulator'),
  emulator_taken: () => new Refusal(409, 'already_taken', 'this run already has an emulator'),
  emulator_day_spent: () => new Refusal(429, 'day_spent', 'this agent has used its emulator time for today'),
};

type Row = { id: string; run_id: string; max_seconds: number; created_at: string };
const toMachine = (r: Row): EmulatorMachine => ({ id: r.id, runId: r.run_id, maxSeconds: r.max_seconds, createdAt: r.created_at });

export function supabaseEmulatorStore(admin: SupabaseClient): EmulatorStore {
  return {
    async take(runId) {
      const { data, error } = await admin
        .rpc('take_emulator', { target_run: runId, longest_seconds: EMULATOR.maxSeconds, day_seconds: EMULATOR.daySeconds })
        .single<Row>();
      if (error) throw REFUSED[error.message]?.() ?? error;
      return toMachine(data);
    },
    async renew(runId, at) {
      const { data, error } = await admin.from('emulator_machines').update({ renewed_at: at.toISOString() }).eq('run_id', runId).is('ended_at', null).select('id');
      if (error) throw error;
      return data.length > 0;
    },
    async open() {
      const { data, error } = await admin
        .from('emulator_machines')
        .select('id, run_id, max_seconds, created_at, renewed_at, agent_runs!inner(state, resume_at)')
        .is('ended_at', null)
        .returns<(Row & { renewed_at: string; agent_runs: { state: string; resume_at: string | null } })[]>();
      if (error) throw error;
      return data.map((r) => ({ ...toMachine(r), renewedAt: r.renewed_at, running: r.agent_runs.state === 'running' && r.agent_runs.resume_at === null }));
    },
    async openOf(runId) {
      const { data, error } = await admin.from('emulator_machines').select('id').eq('run_id', runId).is('ended_at', null);
      if (error) throw error;
      return data.map((r) => r.id as string);
    },
    async end(machineId, at) {
      const { error } = await admin.from('emulator_machines').update({ ended_at: at.toISOString() }).eq('id', machineId).is('ended_at', null);
      if (error) throw error;
    },
  };
}
