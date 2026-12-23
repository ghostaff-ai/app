import { readPlanTask, writePlanTask } from '@ghostaff/shared/record';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { codeReach, mirrorAll, mirrorSource, type PlanSourceRow, type PlanSourceStore } from '../src/codePlanMirror';
import { gitBlobSha as sha } from '../src/memory';
import type { PlanDeps } from '../src/plan';
import type { RecordOrg, RecordRepo, RecordSyncDeps } from '../src/recordSync';
import { fakeRepo } from './fakeMemory';
import { fakePlanStore } from './fixtures/fakePlan';

// A code repo's plans mirrored as tasks of the organisation's plan (plan «Plan sees the work», slice 1): the code
// repo read at its head, the changes committed to the record in one commit signed by Ghostaff, and every source
// taken on the tick, one failing never stopping the rest.

afterEach(() => vi.restoreAllMocks());

const ORG = '10000000-0000-0000-0000-000000000001';
const REPO = 'ghostaff-ai/app';
const NOW = new Date('2026-12-23T10:00:00Z');
const TASKS = 'plan/tareas';

const source = (over: Partial<PlanSourceRow> = {}): PlanSourceRow => ({ orgId: ORG, repo: REPO, plansDir: 'docs/plans', shown: false, headSha: null, ...over });

/** A record and a code repo, both in memory; the code repo counts the blobs read. */
function setup(code: Record<string, string>, record: Record<string, string> = {}) {
  const rec = fakeRepo(record);
  const cod = fakeRepo(code);
  const blobs: string[] = [];
  const codeRepo: RecordRepo = {
    ...cod.repo,
    blob: async (sha) => {
      blobs.push(sha);
      return cod.repo.blob(sha);
    },
  };
  const db = fakePlanStore([], []);
  const deps: PlanDeps = { store: db.store, now: () => NOW };
  return { rec, cod, code: codeRepo, record: rec.repo, blobs, db, deps };
}

const task = (s: ReturnType<typeof setup>, id: string) => {
  const raw = s.rec.state.files[`${TASKS}/${id}.yaml`];
  return raw === undefined ? undefined : readPlanTask(raw);
};

/** What `log` wrote at that level, as its JSON lines. */
const lines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);

const PLANS = {
  'docs/plans/README.md': '# Plans\n',
  'docs/plans/ideas/una-idea.md': '# Una idea\n',
  'docs/plans/ready/plan-tab-v2.md': '# Plan tab v2\n\nPriority: high\n',
  'docs/plans/ongoing/build-first-version.md': '# Build the first version\n',
  'docs/plans/ongoing/soak/record-store.md': 'no heading here\n',
  'src/index.ts': 'export {};\n',
};

describe('mirrorSource', () => {
  it('mirrors the ready and ongoing plans in one commit signed by Ghostaff, reading no idea', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup({ ...PLANS, 'docs/plans/ready/Mal Nombre.md': '# Mal\n' }, { [`${TASKS}/otra.yaml`]: 'titulo: Otra\nestado: por-hacer\n' });
    const head = (await s.code.head()).sha;

    expect(await mirrorSource(s.deps, s.record, s.code, source())).toEqual({ changed: 3, headSha: head });

    expect(s.rec.state.commits.map((c) => c.message)).toEqual(['plan: Ghostaff refleja 3 planes de ghostaff-ai/app']);
    expect(task(s, 'plan-tab-v2')).toMatchObject({ title: 'Plan tab v2', state: 'todo', source: { repo: REPO, plan: 'plan-tab-v2', stage: 'ready' }, created: '2026-12-23' });
    expect(task(s, 'build-first-version')).toMatchObject({ title: 'Build the first version', state: 'doing', source: { repo: REPO, plan: 'build-first-version', stage: 'ongoing' } });
    expect(task(s, 'record-store')).toMatchObject({ title: 'record store', state: 'doing', source: { repo: REPO, plan: 'record-store', stage: 'ongoing' } });
    expect(task(s, 'una-idea')).toBeUndefined();
    expect(task(s, 'otra')).toMatchObject({ title: 'Otra', source: null });
    // An idea is never read: only the three ready and ongoing plans' blobs were.
    expect(s.blobs.sort()).toEqual([PLANS['docs/plans/ready/plan-tab-v2.md'], PLANS['docs/plans/ongoing/build-first-version.md'], PLANS['docs/plans/ongoing/soak/record-store.md']].map(sha).sort());
    // A name that is no record id never mirrors, and says so.
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.mirror.skipped', orgId: ORG, repo: REPO, path: 'ready/Mal Nombre.md' })]);
    // Projected at once, with its source.
    expect(s.db.tasks.get('build-first-version')).toMatchObject({ source: { repo: REPO, plan: 'build-first-version', stage: 'ongoing' } });
  });

  it('returns at once when the head was mirrored, and commits nothing when no plan changed', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const first = await mirrorSource(s.deps, s.record, s.code, source());
    const read = s.blobs.length;

    expect(await mirrorSource(s.deps, s.record, s.code, source({ headSha: first.headSha }))).toEqual({ changed: 0, headSha: first.headSha });
    expect(s.blobs).toHaveLength(read);

    // The head moved, but no plan did.
    s.cod.state.files['src/index.ts'] = 'export const x = 1;\n';
    s.cod.state.head++;
    const moved = await mirrorSource(s.deps, s.record, s.code, source({ headSha: first.headSha }));
    expect(moved.changed).toBe(0);
    expect(moved.headSha).not.toBe(first.headSha);
    expect(s.rec.state.commits).toHaveLength(1);
  });

  it('moves a task with its plan, and keeps its id', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await mirrorSource(s.deps, s.record, s.code, source());
    delete s.cod.state.files['docs/plans/ready/plan-tab-v2.md'];
    s.cod.state.files['docs/plans/ongoing/plan-tab-v2.md'] = '# Plan tab v2, en marcha\n';
    s.cod.state.head++;

    expect((await mirrorSource(s.deps, s.record, s.code, source())).changed).toBe(1);
    expect(s.rec.state.commits.at(-1)!.message).toBe('plan: Ghostaff refleja 1 planes de ghostaff-ai/app');
    expect(task(s, 'plan-tab-v2')).toMatchObject({ title: 'Plan tab v2, en marcha', state: 'doing', source: { stage: 'ongoing' } });
    expect(Object.keys(s.rec.state.files).filter((p) => p.includes('plan-tab-v2'))).toEqual([`${TASKS}/plan-tab-v2.yaml`]);
  });

  it('retires the task of a plan whose file is gone, keeping its state', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await mirrorSource(s.deps, s.record, s.code, source());
    delete s.cod.state.files['docs/plans/ongoing/build-first-version.md'];
    s.cod.state.head++;

    expect((await mirrorSource(s.deps, s.record, s.code, source())).changed).toBe(1);
    expect(task(s, 'build-first-version')).toMatchObject({ state: 'doing', source: { stage: 'retirado' } });
    expect(s.db.tasks.get('build-first-version')!.source).toMatchObject({ stage: 'retirado' });
  });

  it('tries again on the new head when the record moved during the commit', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    s.rec.state.moveOnce = true;
    expect((await mirrorSource(s.deps, s.record, s.code, source())).changed).toBe(3);
    expect(s.rec.state.commits).toHaveLength(1);
    expect(task(s, 'plan-tab-v2')).toMatchObject({ state: 'todo' });
  });

  it('finds the mirrored tasks in the record, not in a stale projection: what a person did stays, nothing twice', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await mirrorSource(s.deps, s.record, s.code, source());
    // A person put it done, and the projection never saw it; another's row is gone from the database.
    const path = `${TASKS}/plan-tab-v2.yaml`;
    s.rec.state.files[path] = writePlanTask(s.rec.state.files[path]!, { state: 'done', done: '2026-12-22' });
    s.db.tasks.delete('build-first-version');
    s.cod.state.files['docs/plans/ongoing/soak/record-store.md'] = '# Record store\n';
    s.cod.state.head++;

    expect((await mirrorSource(s.deps, s.record, s.code, source())).changed).toBe(1);
    expect(task(s, 'plan-tab-v2')).toMatchObject({ state: 'done' });
    expect(task(s, 'record-store')).toMatchObject({ title: 'Record store' });
    expect(Object.keys(s.rec.state.files).filter((p) => p.startsWith(TASKS)).sort()).toEqual(
      [`${TASKS}/build-first-version.yaml`, `${TASKS}/plan-tab-v2.yaml`, `${TASKS}/record-store.yaml`].sort(),
    );
  });

  it('leaves alone the plan of a mirrored task whose file it can’t read, and mirrors the rest', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await mirrorSource(s.deps, s.record, s.code, source());
    s.rec.state.files[`${TASKS}/plan-tab-v2.yaml`] = 'titulo: [\n';
    delete s.cod.state.files['docs/plans/ready/plan-tab-v2.md'];
    s.cod.state.files['docs/plans/ongoing/plan-tab-v2.md'] = '# Plan tab v2\n';
    s.cod.state.files['docs/plans/ready/nuevo.md'] = '# Nuevo\n';
    s.cod.state.head++;

    expect((await mirrorSource(s.deps, s.record, s.code, source())).changed).toBe(1);
    expect(s.rec.state.files[`${TASKS}/plan-tab-v2.yaml`]).toBe('titulo: [\n');
    expect(task(s, 'plan-tab-v2-2')).toBeUndefined();
    expect(task(s, 'nuevo')).toMatchObject({ title: 'Nuevo', source: { plan: 'nuevo', stage: 'ready' } });
    expect(lines(warn)).toContainEqual(expect.objectContaining({ message: 'engine.plan.mirror.unreadable', orgId: ORG, repo: REPO, path: `${TASKS}/plan-tab-v2.yaml` }));
  });

  it('leaves alone another repo’s tasks', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const theirs = 'titulo: Web\nestado: por-hacer\nfuente: { repo: ghostaff-ai/web, plan: plan-tab-v2, etapa: ready }\n';
    const s = setup(PLANS, { [`${TASKS}/plan-tab-v2.yaml`]: theirs });
    await mirrorSource(s.deps, s.record, s.code, source());
    expect(s.rec.state.files[`${TASKS}/plan-tab-v2.yaml`]).toBe(theirs);
    expect(task(s, 'plan-tab-v2-2')).toMatchObject({ source: { repo: REPO, plan: 'plan-tab-v2' } });
  });

  it('commits nothing when the plans folder is missing or a plan can’t be read', async () => {
    const s = setup({ 'src/index.ts': 'x' });
    await expect(mirrorSource(s.deps, s.record, s.code, source())).rejects.toThrow(/docs\/plans/);
    const t = setup(PLANS);
    const broken: RecordRepo = { ...t.code, blob: async () => Promise.reject(new Error('GitHub 502')) };
    await expect(mirrorSource(t.deps, t.record, broken, source())).rejects.toThrow('GitHub 502');
    expect(s.rec.state.commits).toEqual([]);
    expect(t.rec.state.commits).toEqual([]);
  });
});

/** Sources in memory, with the heads written. */
function sourceStore(rows: PlanSourceRow[]) {
  const written: Array<{ orgId: string; repo: string; headSha: string }> = [];
  const store: PlanSourceStore = {
    sources: async () => rows,
    mirrored: async (orgId, repo, headSha) => {
      written.push({ orgId, repo, headSha });
    },
  };
  return { store, written };
}

describe('mirrorAll', () => {
  it('takes every source; one that fails is logged and the rest go on, its head left unwritten', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const WEB = 'ghostaff-ai/web';
    const { store, written } = sourceStore([source({ repo: WEB }), source()]);
    const reach = async (_org: string, repo: string) => {
      if (repo === WEB) throw new Error('GitHub refused an installation token for ghostaff-ai/web: 404');
      return { record: s.record, code: s.code };
    };

    expect(await mirrorAll(s.deps, store, reach)).toBe(3);
    expect(written).toEqual([{ orgId: ORG, repo: REPO, headSha: (await s.code.head()).sha }]);
    expect(lines(error)).toEqual([expect.objectContaining({ message: 'engine.plan.mirror.failed', orgId: ORG, repo: WEB })]);
  });

  it('writes the head when nothing changed, and nothing when the head was already mirrored', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup({ 'docs/plans/ideas/una.md': '# Una\n' });
    const head = (await s.code.head()).sha;
    const fresh = sourceStore([source()]);
    expect(await mirrorAll(s.deps, fresh.store, async () => ({ record: s.record, code: s.code }))).toBe(0);
    expect(fresh.written).toEqual([{ orgId: ORG, repo: REPO, headSha: head }]);
    const done = sourceStore([source({ headSha: head })]);
    await mirrorAll(s.deps, done.store, async () => ({ record: s.record, code: s.code }));
    expect(done.written).toEqual([]);
  });

  it('does not write the head when the code repo can’t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = setup(PLANS);
    const down: RecordRepo = { ...s.code, head: async () => Promise.reject(new Error('GitHub 503 on GET')) };
    const { store, written } = sourceStore([source()]);
    expect(await mirrorAll(s.deps, store, async () => ({ record: s.record, code: down }))).toBe(0);
    expect(written).toEqual([]);
    expect(s.rec.state.commits).toEqual([]);
  });

  it('says once per tick that an organisation can’t be reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = setup(PLANS);
    const { store, written } = sourceStore([source(), source({ repo: 'ghostaff-ai/web' })]);
    expect(await mirrorAll(s.deps, store, async () => null)).toBe(0);
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.mirror.unreachable', orgId: ORG })]);
    expect(written).toEqual([]);
  });
});

describe('codeReach', () => {
  const GITHUB_ORG: RecordOrg = { id: ORG, slug: 'g', repo: 'records/g', host: 'ghostaff', installation: 42 };
  const sync = (org: RecordOrg | null): RecordSyncDeps =>
    ({ store: { orgWithRecord: async () => org }, tokens: null, forgejo: { url: 'http://forgejo', adminToken: 't', adminUser: 'ghostaff' } }) as unknown as RecordSyncDeps;

  it('mints a read token for the code repo with the organisation’s installation', async () => {
    const minted: unknown[] = [];
    const reach = codeReach(sync(GITHUB_ORG), async (installation, repo, access) => {
      minted.push({ installation, repo, access });
      return { token: 'ghs_x', expiresAt: '2026-12-23T11:00:00Z' };
    });
    const got = await reach(ORG, REPO);
    expect(got).not.toBeNull();
    expect(minted).toEqual([{ installation: 42, repo: REPO, access: 'read' }]);
  });

  it('is null without an installation, a record or the GitHub App', async () => {
    const token = vi.fn();
    const { installation: _none, ...noInstallation } = GITHUB_ORG;
    expect(await codeReach(sync(noInstallation as RecordOrg), token)(ORG, REPO)).toBeNull();
    expect(await codeReach(sync(null), token)(ORG, REPO)).toBeNull();
    expect(await codeReach(sync(GITHUB_ORG), null)(ORG, REPO)).toBeNull();
    expect(token).not.toHaveBeenCalled();
  });
});
