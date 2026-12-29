import { readPlanTask, writePlanTask } from '@ghostaff/shared/record';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CodeCommit } from '../src/codeEvidence';
import { cachedRepoToken } from '../src/githubApp';
import { codeReach, mirrorAll, mirrorSource, type PlanSourceRow, type PlanSourceStore, type SourceRepos } from '../src/codePlanMirror';
import type { MirroredTask } from '../src/codePlans';
import { gitBlobSha as sha } from '../src/memory';
import type { PlanDeps } from '../src/plan';
import type { RecordOrg, RecordRepo, RecordSyncDeps } from '../src/recordSync';
import { fakeRepo } from './fakeMemory';
import { fakeEvidenceStore } from './fixtures/fakeCodeEvidence';
import { fakeCodeHost } from './fixtures/fakeCodeHost';
import { fakePlanStore } from './fixtures/fakePlan';

// A code repo's plans mirrored as tasks of the organisation's plan (plan «Plan sees the work», slices 1 and 2): the
// code repo read at its head, its code's evidence read on every tick, the changes committed to the record in one
// commit signed by Ghostaff, and every source taken on the tick, one failing never stopping the rest.

afterEach(() => vi.restoreAllMocks());

const ORG = '10000000-0000-0000-0000-000000000001';
const REPO = 'ghostaff-ai/app';
const NOW = new Date('2026-12-23T10:00:00Z');
const TASKS = 'plan/tareas';

const source = (over: Partial<PlanSourceRow> = {}): PlanSourceRow => ({
  orgId: ORG,
  repo: REPO,
  plansDir: 'docs/plans',
  shown: false,
  headSha: null,
  branch: null,
  roads: [],
  roadsRefused: [],
  doneEnv: 'beta',
  evidenceFailures: 0,
  evidenceFailedAt: null,
  headBranch: null,
  walkStuckSha: null,
  walkStuckFailures: 0,
  mirrorFailures: 0,
  mirrorFailedAt: null,
  ...over,
});

/**
 * A record and a code repo, both in memory, the code repo counting the blobs read; its GitHub (commits, pull
 * requests, runs) follows the code repo's head, and the evidence store reads the projected tasks.
 */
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
  const gh = fakeCodeHost();
  gh.host.head = async () => cod.repo.head();
  const rows = (): MirroredTask[] =>
    [...db.tasks.values()].flatMap((t) => (t.source?.repo === REPO ? [{ id: t.recordId, source: t.source, state: t.state, title: t.title, done: t.done }] : []));
  const ev = fakeEvidenceStore(rows);
  const repos: SourceRepos = { record: rec.repo, code: codeRepo, host: gh.host };
  /** The code repo's files at the last commit GitHub holds. */
  let pushed = { ...cod.state.files };
  /** The code repo's files as they are now, committed on top of its head: GitHub holds that commit with the paths it changed. */
  const push = async (over: Partial<CodeCommit> = {}) => {
    const parent = (await cod.repo.head()).sha;
    cod.state.head++;
    const paths = [...new Set([...Object.keys(pushed), ...Object.keys(cod.state.files)])].filter((p) => pushed[p] !== cod.state.files[p]);
    gh.state.commits.push({
      sha: (await cod.repo.head()).sha,
      parents: [parent],
      message: 'feat: x',
      author: 'jaimerd43',
      date: NOW.toISOString(),
      files: paths.sort().map((path) => ({ path, previous: null })),
      ...over,
    });
    pushed = { ...cod.state.files };
  };
  // The code repo's first commit, as fakeRepo names it.
  gh.state.commits.push({ sha: '1'.padStart(40, 'c'), parents: [], message: 'init', author: 'jaimerd43', date: NOW.toISOString(), files: [] });
  const mirror = (over: Partial<PlanSourceRow> = {}) => mirrorSource(deps, ev.store, repos, source(over), new Set());
  return { rec, cod, code: codeRepo, record: rec.repo, blobs, db, deps, gh, ev, repos, push, mirror };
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

    expect(await s.mirror()).toEqual({ changed: 3, head: { branch: 'main', sha: head } });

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
    const first = await s.mirror();
    const read = s.blobs.length;

    expect(await s.mirror({ headSha: first.head.sha })).toEqual({ changed: 0, head: first.head });
    expect(s.blobs).toHaveLength(read);

    // The head moved, but no plan did.
    s.cod.state.files['src/index.ts'] = 'export const x = 1;\n';
    await s.push();
    const moved = await s.mirror({ headSha: first.head.sha });
    expect(moved.changed).toBe(0);
    expect(moved.head.sha).not.toBe(first.head.sha);
    expect(s.rec.state.commits).toHaveLength(1);
  });

  it('moves a task with its plan, and keeps its id', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await s.mirror();
    delete s.cod.state.files['docs/plans/ready/plan-tab-v2.md'];
    s.cod.state.files['docs/plans/ongoing/plan-tab-v2.md'] = '# Plan tab v2, en marcha\n';
    await s.push();

    expect((await s.mirror()).changed).toBe(1);
    expect(s.rec.state.commits.at(-1)!.message).toBe('plan: Ghostaff refleja 1 plan de ghostaff-ai/app');
    expect(task(s, 'plan-tab-v2')).toMatchObject({ title: 'Plan tab v2, en marcha', state: 'doing', source: { stage: 'ongoing' } });
    expect(Object.keys(s.rec.state.files).filter((p) => p.includes('plan-tab-v2'))).toEqual([`${TASKS}/plan-tab-v2.yaml`]);
  });

  it('retires the task of a plan whose file is gone, keeping its state', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await s.mirror();
    delete s.cod.state.files['docs/plans/ongoing/build-first-version.md'];
    await s.push();

    expect((await s.mirror()).changed).toBe(1);
    expect(task(s, 'build-first-version')).toMatchObject({ state: 'doing', source: { stage: 'retirado' } });
    expect(s.db.tasks.get('build-first-version')!.source).toMatchObject({ stage: 'retirado' });
  });

  it('tries again on the new head when the record moved during the commit', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    s.rec.state.moveOnce = true;
    expect((await s.mirror()).changed).toBe(3);
    expect(s.rec.state.commits).toHaveLength(1);
    expect(task(s, 'plan-tab-v2')).toMatchObject({ state: 'todo' });
  });

  it('finds the mirrored tasks in the record, not in a stale projection: what a person did stays, nothing twice', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await s.mirror();
    // A person put it done, and the projection never saw it; another's row is gone from the database.
    const path = `${TASKS}/plan-tab-v2.yaml`;
    s.rec.state.files[path] = writePlanTask(s.rec.state.files[path]!, { state: 'done', done: '2026-12-22' });
    s.db.tasks.delete('build-first-version');
    s.cod.state.files['docs/plans/ongoing/soak/record-store.md'] = '# Record store\n';
    await s.push();

    expect((await s.mirror()).changed).toBe(1);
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
    await s.mirror();
    s.rec.state.files[`${TASKS}/plan-tab-v2.yaml`] = 'titulo: [\n';
    delete s.cod.state.files['docs/plans/ready/plan-tab-v2.md'];
    s.cod.state.files['docs/plans/ongoing/plan-tab-v2.md'] = '# Plan tab v2\n';
    s.cod.state.files['docs/plans/ready/nuevo.md'] = '# Nuevo\n';
    await s.push();

    expect((await s.mirror()).changed).toBe(1);
    expect(s.rec.state.files[`${TASKS}/plan-tab-v2.yaml`]).toBe('titulo: [\n');
    expect(task(s, 'plan-tab-v2-2')).toBeUndefined();
    expect(task(s, 'nuevo')).toMatchObject({ title: 'Nuevo', source: { plan: 'nuevo', stage: 'ready' } });
    expect(lines(warn)).toContainEqual(expect.objectContaining({ message: 'engine.plan.mirror.unreadable', orgId: ORG, repo: REPO, path: `${TASKS}/plan-tab-v2.yaml` }));
  });

  it('leaves alone another repo’s tasks', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const theirs = 'titulo: Web\nestado: por-hacer\nfuente: { repo: ghostaff-ai/web, plan: plan-tab-v2, etapa: ready }\n';
    const s = setup(PLANS, { [`${TASKS}/plan-tab-v2.yaml`]: theirs });
    await s.mirror();
    expect(s.rec.state.files[`${TASKS}/plan-tab-v2.yaml`]).toBe(theirs);
    expect(task(s, 'plan-tab-v2-2')).toMatchObject({ source: { repo: REPO, plan: 'plan-tab-v2' } });
  });

  it('commits nothing when the plans folder is missing or a plan can’t be read', async () => {
    const s = setup({ 'src/index.ts': 'x' });
    await expect(s.mirror()).rejects.toThrow(/docs\/plans/);
    const t = setup(PLANS);
    const broken: RecordRepo = { ...t.code, blob: async () => Promise.reject(new Error('GitHub 502')) };
    await expect(mirrorSource(t.deps, t.ev.store, { ...t.repos, code: broken }, source(), new Set())).rejects.toThrow('GitHub 502');
    expect(s.rec.state.commits).toEqual([]);
    expect(t.rec.state.commits).toEqual([]);
  });
});

describe('mirrorSource: what the code says', () => {
  const ENGINE = { name: 'engine', workflow: 'ci.yml', job: 'Deploy', paths: ['apps/engine/'] };

  it('starts a todo task in ready/ on an open pull request, the head where it was, and reads the record only then', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const { head } = await s.mirror();
    const read = s.blobs.length;
    expect(task(s, 'plan-tab-v2')).toMatchObject({ state: 'todo' });

    // Nothing new: no commit, and the record is not read.
    const at = vi.spyOn(s.record, 'head');
    expect(await s.mirror({ headSha: head.sha })).toEqual({ changed: 0, head });
    expect(at).not.toHaveBeenCalled();

    s.gh.state.pulls.push({
      number: 371,
      title: 'feat: plan tab v2',
      headSha: 'p1',
      updatedAt: '2026-12-23T09:00:00Z',
      files: [
        { path: 'apps/mobile/app/plan.tsx', previous: null },
        { path: 'docs/plans/ready/plan-tab-v2.md', previous: null },
      ],
    });
    expect(await s.mirror({ headSha: head.sha })).toEqual({ changed: 1, head });
    expect(task(s, 'plan-tab-v2')).toMatchObject({ state: 'doing', source: { stage: 'ready' } });
    expect(s.rec.state.commits.at(-1)!.message).toBe('plan: Ghostaff refleja 1 plan de ghostaff-ai/app');
    // No plan was read again: the head never moved.
    expect(s.blobs).toHaveLength(read);
    expect(s.db.tasks.get('plan-tab-v2')).toMatchObject({ state: 'doing' });

    // Once projected, nothing more to do.
    at.mockClear();
    expect(await s.mirror({ headSha: head.sha })).toEqual({ changed: 0, head });
    expect(at).not.toHaveBeenCalled();
  });

  it('closes a retired plan with code on the day its code reached beta', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await s.mirror();
    s.cod.state.files['apps/engine/x.ts'] = 'export const x = 1;\n';
    s.cod.state.files['docs/plans/ongoing/build-first-version.md'] = '# Build the first version\n\nDone.\n';
    await s.push({ date: '2026-12-21T10:00:00Z' });
    const coded = (await s.code.head()).sha;
    s.gh.state.workflows['ci.yml'] = [{ id: 1, sha: coded, at: '2026-12-22T09:00:00Z', event: 'push', branch: 'main', jobs: [{ name: 'Deploy', conclusion: 'success' }] }];
    delete s.cod.state.files['docs/plans/ongoing/build-first-version.md'];
    await s.push();

    expect((await s.mirror({ roads: [ENGINE] })).changed).toBe(1);
    expect(task(s, 'build-first-version')).toMatchObject({ state: 'done', done: '2026-12-22', source: { stage: 'retirado' } });
  });

  it('closes a retired plan whose code has not reached beta today', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await s.mirror();
    s.cod.state.files['apps/engine/x.ts'] = 'export const x = 1;\n';
    s.cod.state.files['docs/plans/ongoing/build-first-version.md'] = '# Build the first version\n\nDone.\n';
    await s.push({ date: '2026-12-21T10:00:00Z' });
    delete s.cod.state.files['docs/plans/ongoing/build-first-version.md'];
    await s.push();
    s.gh.state.workflows['ci.yml'] = [];

    await s.mirror({ roads: [ENGINE] });
    expect(task(s, 'build-first-version')).toMatchObject({ state: 'done', done: '2026-12-23' });
  });

  it('reopens a done task when new code for its plan lands on a later day', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await s.mirror();
    const path = `${TASKS}/plan-tab-v2.yaml`;
    s.rec.state.files[path] = writePlanTask(s.rec.state.files[path]!, { state: 'done', done: '2026-12-20' });
    s.cod.state.files['apps/mobile/app/plan.tsx'] = 'export {};\n';
    s.cod.state.files['docs/plans/ready/plan-tab-v2.md'] = '# Plan tab v2\n\nPriority: high\n\nA follow-up.\n';
    await s.push();

    expect((await s.mirror()).changed).toBe(1);
    expect(task(s, 'plan-tab-v2')).toMatchObject({ state: 'doing', done: null });
  });

  it('starts at once the task of a plan whose code was written while it was an idea, when it reaches ready/', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    await s.mirror();
    s.cod.state.files['apps/engine/idea.ts'] = 'export {};\n';
    s.cod.state.files['docs/plans/ideas/una-idea.md'] = '# Una idea\n\nA spike.\n';
    await s.push();
    await s.mirror();
    expect(task(s, 'una-idea')).toBeUndefined();

    delete s.cod.state.files['docs/plans/ideas/una-idea.md'];
    s.cod.state.files['docs/plans/ready/una-idea.md'] = '# Una idea\n';
    await s.push();
    expect((await s.mirror()).changed).toBe(1);
    expect(task(s, 'una-idea')).toMatchObject({ title: 'Una idea', state: 'doing', created: '2026-12-23', source: { plan: 'una-idea', stage: 'ready' } });
  });

  it('mirrors the plans on the evidence already stored when the evidence can’t be read, saying so', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    s.gh.host.openPulls = async () => Promise.reject(new Error('GitHub 502 on pulls'));

    expect((await s.mirror()).changed).toBe(3);
    expect(task(s, 'plan-tab-v2')).toMatchObject({ state: 'todo' });
    expect(lines(error)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.failed', orgId: ORG, repo: REPO })]);
  });

  it('tries the evidence’s change again on the next tick when the record’s commit failed', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const { head } = await s.mirror();
    s.gh.state.pulls.push({ number: 5, title: 'wip', headSha: 'p5', updatedAt: '2026-12-23T09:00:00Z', files: [{ path: 'src/a.ts', previous: null }, { path: 'docs/plans/ready/plan-tab-v2.md', previous: null }] });
    const commit = s.record.commit;
    s.record.commit = async () => Promise.reject(new Error('Forgejo 502'));
    await expect(s.mirror({ headSha: head.sha })).rejects.toThrow('Forgejo 502');
    // The pull request is stored: the evidence itself no longer changes.
    expect(s.ev.state.pulls.get(5)).toMatchObject({ open: true, plans: ['plan-tab-v2'] });

    s.record.commit = commit;
    expect(await s.mirror({ headSha: head.sha })).toEqual({ changed: 1, head });
    expect(task(s, 'plan-tab-v2')).toMatchObject({ state: 'doing' });
  });
});

/** Sources in memory, with the heads written and the mirror's failures kept on them, as the database would. */
function sourceStore(rows: PlanSourceRow[]) {
  const written: Array<{ orgId: string; repo: string; headSha: string }> = [];
  const failures: Array<{ repo: string; failures: number; failedAt: string | null }> = [];
  const row = (orgId: string, repo: string) => rows.find((r) => r.orgId === orgId && r.repo === repo)!;
  const store: PlanSourceStore = {
    sources: async () => structuredClone(rows),
    mirrored: async (orgId, repo, headSha) => {
      written.push({ orgId, repo, headSha });
      row(orgId, repo).headSha = headSha;
    },
    saveMirrorFailures: async (orgId, repo, n, failedAt) => {
      // `plan_sources_mirror_failures`: a failure has its time, and none has none.
      if ((n === 0) !== (failedAt === null)) throw new Error(`mirror failures ${n} at ${failedAt}`);
      failures.push({ repo, failures: n, failedAt });
      Object.assign(row(orgId, repo), { mirrorFailures: n, mirrorFailedAt: failedAt });
    },
  };
  return { store, written, failures };
}

/** A minute after NOW, `n` times. */
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

describe('mirrorAll', () => {
  it('takes every source; one that fails is logged and the rest go on, its head left unwritten', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const WEB = 'ghostaff-ai/web';
    const { store, written } = sourceStore([source({ repo: WEB }), source()]);
    const reach = async (_org: string, repo: string) => {
      if (repo === WEB) throw new Error('GitHub refused an installation token for ghostaff-ai/web: 404');
      return s.repos;
    };

    expect(await mirrorAll(s.deps, store, s.ev.store, reach, new Set())).toBe(3);
    expect(written).toEqual([{ orgId: ORG, repo: REPO, headSha: (await s.code.head()).sha }]);
    expect(lines(error)).toEqual([expect.objectContaining({ message: 'engine.plan.mirror.failed', orgId: ORG, repo: WEB })]);
  });

  it('writes the head when nothing changed, and nothing when the head was already mirrored', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup({ 'docs/plans/ideas/una.md': '# Una\n' });
    const head = (await s.code.head()).sha;
    const fresh = sourceStore([source()]);
    expect(await mirrorAll(s.deps, fresh.store, s.ev.store, async () => s.repos, new Set())).toBe(0);
    expect(fresh.written).toEqual([{ orgId: ORG, repo: REPO, headSha: head }]);
    const done = sourceStore([source({ headSha: head })]);
    await mirrorAll(s.deps, done.store, s.ev.store, async () => s.repos, new Set());
    expect(done.written).toEqual([]);
  });

  it('does not write the head when the code repo can’t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = setup(PLANS);
    const down = { ...s.gh.host, head: async () => Promise.reject(new Error('GitHub 503 on GET')) };
    const { store, written } = sourceStore([source()]);
    expect(await mirrorAll(s.deps, store, s.ev.store, async () => ({ ...s.repos, host: down }), new Set())).toBe(0);
    expect(written).toEqual([]);
    expect(s.rec.state.commits).toEqual([]);
  });

  it('says once per tick that an organisation can’t be reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = setup(PLANS);
    const { store, written } = sourceStore([source(), source({ repo: 'ghostaff-ai/web' })]);
    expect(await mirrorAll(s.deps, store, s.ev.store, async () => null, new Set())).toBe(0);
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.mirror.unreachable', orgId: ORG })]);
    expect(written).toEqual([]);
  });

  it('skips a source that failed until its wait is over, logging once per wait, and forgets the failures once it mirrors', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const { store, failures } = sourceStore([source()]);
    let clock = NOW;
    const deps = { ...s.deps, now: () => clock };
    let broken = true;
    const reach = vi.fn(async () => {
      if (broken) throw new Error('GitHub refused an installation token for ghostaff-ai/app: 404');
      return s.repos;
    });
    const tick = async (at: Date) => {
      clock = at;
      return mirrorAll(deps, store, s.ev.store, reach, new Set());
    };

    await tick(NOW);
    // Within its minute: not tried, not said.
    await tick(minutes(0.5));
    expect(reach).toHaveBeenCalledTimes(1);
    // Tried after it, failing again: two minutes now.
    await tick(minutes(1));
    await tick(minutes(2.5));
    expect(reach).toHaveBeenCalledTimes(2);
    broken = false;
    expect(await tick(minutes(3))).toBe(3);
    expect(reach).toHaveBeenCalledTimes(3);

    expect(failures).toEqual([
      { repo: REPO, failures: 1, failedAt: NOW.toISOString() },
      { repo: REPO, failures: 2, failedAt: minutes(1).toISOString() },
      { repo: REPO, failures: 0, failedAt: null },
    ]);
    expect(lines(error)).toEqual([
      expect.objectContaining({ message: 'engine.plan.mirror.failed', orgId: ORG, repo: REPO, failures: 1, retryInMinutes: 1 }),
      expect.objectContaining({ message: 'engine.plan.mirror.failed', orgId: ORG, repo: REPO, failures: 2, retryInMinutes: 2 }),
    ]);
    // Nothing more to forget on the next tick.
    await tick(minutes(4));
    expect(failures).toHaveLength(3);
  });

  it('warns once per wait that a source’s organisation can’t be reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = setup(PLANS);
    const { store, failures } = sourceStore([source()]);
    let clock = NOW;
    const deps = { ...s.deps, now: () => clock };
    const reach = vi.fn(async () => null);
    for (const at of [0, 0.5, 1, 2, 2.5]) {
      clock = minutes(at);
      await mirrorAll(deps, store, s.ev.store, reach, new Set());
    }
    expect(reach).toHaveBeenCalledTimes(2);
    expect(failures.map((f) => f.failures)).toEqual([1, 2]);
    expect(lines(warn)).toEqual([
      expect.objectContaining({ message: 'engine.plan.mirror.unreachable', orgId: ORG, repo: REPO, failures: 1, retryInMinutes: 1 }),
      expect.objectContaining({ message: 'engine.plan.mirror.unreachable', orgId: ORG, repo: REPO, failures: 2, retryInMinutes: 2 }),
    ]);
  });

  it('mirrors the plans while the source’s evidence backs off, reading none of it', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const asked = [vi.spyOn(s.gh.host, 'history'), vi.spyOn(s.gh.host, 'openPulls')];
    const { store, written } = sourceStore([source({ roads: [], evidenceFailures: 3, evidenceFailedAt: minutes(-1).toISOString() })]);

    expect(await mirrorAll(s.deps, store, s.ev.store, async () => s.repos, new Set())).toBe(3);
    for (const a of asked) expect(a).not.toHaveBeenCalled();
    expect(written).toHaveLength(1);
  });

  it('reads no evidence of a source with a road refused, and says so once over two ticks', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const asked = [vi.spyOn(s.gh.host, 'history'), vi.spyOn(s.gh.host, 'openPulls'), vi.spyOn(s.gh.host, 'runs')];
    const refused = ['El camino «roto» no tiene `job`: el job que despliega.'];
    const { store } = sourceStore([source({ roads: null, roadsRefused: refused })]);
    const said = new Set<string>();

    expect(await mirrorAll(s.deps, store, s.ev.store, async () => s.repos, said)).toBe(3);
    s.cod.state.files['docs/plans/ready/nuevo.md'] = '# Nuevo\n';
    await s.push();
    expect(await mirrorAll(s.deps, store, s.ev.store, async () => s.repos, said)).toBe(1);

    for (const a of asked) expect(a).not.toHaveBeenCalled();
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.unconfigured', orgId: ORG, repo: REPO, refused })]);
  });

  it('starts the evidence again on the next tick when starting it again failed: the head mirrored leaves its branch alone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(PLANS);
    const restart = s.ev.store.restart;
    let tries = 0;
    s.ev.store.restart = async (orgId, repo) => {
      if (++tries === 1) throw new Error('database: delete failed');
      return restart(orgId, repo);
    };
    // Its commits were walked on another branch than the one read now.
    const { store, written } = sourceStore([source({ headBranch: 'develop' })]);

    await mirrorAll(s.deps, store, s.ev.store, async () => s.repos, new Set());
    expect(written).toHaveLength(1);
    expect((await store.sources())[0]!.headBranch).toBe('develop');
    await mirrorAll(s.deps, store, s.ev.store, async () => s.repos, new Set());
    expect(tries).toBe(2);
    expect(s.ev.state.calls.restart).toBe(1);
  });
});

describe('codeReach', () => {
  const GITHUB_ORG: RecordOrg = { id: ORG, slug: 'g', repo: 'records/g', host: 'ghostaff', installation: 42 };
  const sync = (org: RecordOrg | null): RecordSyncDeps =>
    ({ store: { orgWithRecord: async () => org }, tokens: null, forgejo: { url: 'http://forgejo', adminToken: 't', adminUser: 'ghostaff' } }) as unknown as RecordSyncDeps;

  it('mints one token that reads the code repo, its pull requests and Actions, with the organisation’s installation', async () => {
    const minted: unknown[] = [];
    const reach = codeReach(sync(GITHUB_ORG), async (installation, repo, access) => {
      minted.push({ installation, repo, access });
      return { token: 'ghs_x', expiresAt: '2026-12-23T11:00:00Z' };
    });
    const got = await reach(ORG, REPO);
    expect(got).not.toBeNull();
    expect(minted).toEqual([{ installation: 42, repo: REPO, access: 'evidence' }]);
  });

  it('mints the token once over two ticks while it is good, and again near its expiry', async () => {
    let clock = Date.parse('2026-12-23T10:00:00Z');
    const minted: string[] = [];
    const token = cachedRepoToken(
      async (_installation, repo) => {
        minted.push(repo);
        return { token: `ghs_${minted.length}`, expiresAt: new Date(clock + 60 * 60_000).toISOString() };
      },
      'evidence',
      () => clock,
    );
    const reach = codeReach(sync(GITHUB_ORG), token);
    await reach(ORG, REPO);
    clock += 60_000;
    await reach(ORG, REPO);
    expect(minted).toEqual([REPO]);
    clock += 55 * 60_000;
    await reach(ORG, REPO);
    expect(minted).toEqual([REPO, REPO]);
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
