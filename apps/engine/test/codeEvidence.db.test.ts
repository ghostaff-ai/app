// A source's code evidence against a real Postgres, skipped unless one is given (`pnpm test:db` against the local
// Supabase). codeEvidenceSync.test.ts drives a fake of this store (fixtures/fakeCodeEvidence.ts); this checks the
// queries keep what that fake assumes: the walk's stored shas and places, the commits waiting with their code paths
// (unknown ones too) and reached, the pull requests still open, each road as followed (judged, failed, then proved),
// the walk's stuck commit, a walk started again, what the linked code says of each plan, and the projected tasks that
// mirror the repo.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StoredCommit } from '../src/codeEvidenceSync';
import { projectPlan } from '../src/plan';
import { supabaseCodeEvidenceStore, supabasePlanSourceStore, supabaseRecordStore } from '../src/recordStore';
import { fakeRepo } from './fakeMemory';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

afterEach(() => vi.restoreAllMocks());

describe.skipIf(!url || !key)('the code evidence, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const REPO = 'ghostaff-ai/app';
  const OTHER = 'ghostaff-ai/web';

  const commit = (sha: string, seq: number, over: Partial<StoredCommit> = {}): StoredCommit => ({
    sha,
    seq,
    committedAt: '2026-12-22T10:00:00+00:00',
    author: 'jaimerd43',
    message: `feat: ${sha}`,
    pr: null,
    plans: [],
    paths: [],
    reachedAt: null,
    ...over,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `ce-${orgId.slice(0, 8)}`, name: 'Evidencia' }),
      await admin.from('plan_sources').insert([
        {
          org_id: orgId,
          repo: REPO,
          shown: false,
          branch: 'develop',
          done_env: 'staging',
          roads: [
            { name: 'engine', workflow: 'ci.yml', job: 'Deploy', paths: ['apps/engine/'] },
            { name: 'roto', workflow: 'ci', paths: ['x/'] },
          ],
        },
      ]),
      // Alone: in one insert, the columns it leaves out would be written null.
      await admin.from('plan_sources').insert({ org_id: orgId, repo: OTHER, shown: false }),
    ]) {
      if (r.error) throw r.error;
    }
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
  });

  it('gives a source its branch, its roads and its environment; with a road refused, no roads and why', async () => {
    const sources = supabasePlanSourceStore(admin);
    const ours = async () => (await sources.sources()).filter((s) => s.orgId === orgId).map(({ repo, branch, roads, roadsRefused, doneEnv }) => ({ repo, branch, roads, roadsRefused, doneEnv }));
    expect(await ours()).toEqual([
      // One road refused leaves them all not set: its commits would otherwise be in beta once walked (fail closed).
      { repo: REPO, branch: 'develop', roads: null, roadsRefused: [expect.stringContaining('«roto»')], doneEnv: 'staging' },
      // Its roads never set: not configured, which is not «nothing deploys».
      { repo: OTHER, branch: null, roads: null, roadsRefused: [], doneEnv: 'beta' },
    ]);
    const engine = { name: 'engine', workflow: 'ci.yml', job: 'Deploy', paths: ['apps/engine/'] };
    const fixed = await admin.from('plan_sources').update({ roads: [engine] }).eq('org_id', orgId).eq('repo', REPO);
    if (fixed.error) throw fixed.error;
    expect((await ours())[0]).toEqual({ repo: REPO, branch: 'develop', roads: [engine], roadsRefused: [], doneEnv: 'staging' });
  });

  it('keeps a source’s evidence failures and when the last was, and forgets them, as the source is read', async () => {
    const store = supabaseCodeEvidenceStore(admin);
    const failures = async () => (await supabasePlanSourceStore(admin).sources()).filter((x) => x.orgId === orgId).map((x) => [x.repo, x.evidenceFailures, x.evidenceFailedAt && Date.parse(x.evidenceFailedAt)]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await failures()).toEqual([
      [REPO, 0, null],
      [OTHER, 0, null],
    ]);
    await store.saveFailures(orgId, REPO, 3, '2026-12-24T10:00:00+00:00');
    expect(await failures()).toEqual([
      [REPO, 3, Date.parse('2026-12-24T10:00:00Z')],
      [OTHER, 0, null],
    ]);
    // A failure without its time is refused.
    await expect(store.saveFailures(orgId, REPO, 1, null)).rejects.toMatchObject({ code: '23514' });
    await store.saveFailures(orgId, REPO, 0, null);
    expect((await failures())[0]).toEqual([REPO, 0, null]);
  });

  it('stores the walk with the branch first, and knows each stored sha’s place, one source’s apart from another’s', async () => {
    const store = supabaseCodeEvidenceStore(admin);
    expect(await store.lastSeq(orgId, REPO)).toBeNull();

    await store.addCommits(orgId, REPO, 'develop', [
      commit('a1', 1, { plans: ['plan-a'], paths: ['apps/engine/a.ts', 'apps/web/b.tsx'], pr: 356, author: null }),
      commit('a2', 2, { reachedAt: '2026-12-22T10:00:00+00:00' }),
      // Its files unread.
      commit('a3', 3, { paths: null }),
    ]);
    await store.addCommits(orgId, OTHER, 'main', [commit('a1', 1)]);

    const branch = await admin.from('plan_sources').select('head_branch').eq('org_id', orgId).eq('repo', REPO).single<{ head_branch: string }>();
    expect(branch.data!.head_branch).toBe('develop');
    expect(await store.lastSeq(orgId, REPO)).toBe(3);
    const authors = await admin.from('code_commits').select('sha, author').eq('org_id', orgId).eq('repo', REPO).order('seq').returns<Array<{ sha: string; author: string | null }>>();
    // GitHub gave nobody for a1: stored as nobody.
    expect(authors.data!.map((c) => c.author)).toEqual([null, 'jaimerd43', 'jaimerd43']);
    // More shas than one query takes.
    const asked = [...Array.from({ length: 150 }, (_, i) => `x${i}`), 'a3', 'a1'];
    expect(await store.knownShas(orgId, REPO, asked)).toEqual(
      new Map([
        ['a3', 3],
        ['a1', 1],
      ]),
    );
    expect(await store.knownShas(orgId, OTHER, ['a1', 'a3'])).toEqual(new Map([['a1', 1]]));
    // A sha stored twice for one source is refused: the walk never stores one again.
    await expect(store.addCommits(orgId, REPO, 'develop', [commit('a3', 4)])).rejects.toMatchObject({ code: '23505' });
  });

  it('gives the commits not in beta with their code paths, unknown ones as null, and puts in beta only those not there yet', async () => {
    const store = supabaseCodeEvidenceStore(admin);
    expect(await store.pending(orgId, REPO)).toEqual([
      { sha: 'a1', seq: 1, paths: ['apps/engine/a.ts', 'apps/web/b.tsx'] },
      { sha: 'a3', seq: 3, paths: null },
    ]);
    await store.reached(orgId, REPO, ['a1', 'a2'], '2026-12-23T08:00:00+00:00');
    expect(await store.pending(orgId, REPO)).toEqual([{ sha: 'a3', seq: 3, paths: null }]);
    const { data } = await admin.from('code_commits').select('sha, reached_at').eq('org_id', orgId).eq('repo', REPO).order('seq').returns<Array<{ sha: string; reached_at: string }>>();
    expect(data!.map((c) => [c.sha, c.reached_at && Date.parse(c.reached_at)])).toEqual([
      ['a1', Date.parse('2026-12-23T08:00:00Z')],
      // Already in beta: kept.
      ['a2', Date.parse('2026-12-22T10:00:00Z')],
      ['a3', null],
    ]);
  });

  it('keeps each road, one row per road: judged before any run proved it, failing, then the run that did, its failures forgotten', async () => {
    const store = supabaseCodeEvidenceStore(admin);
    expect(await store.roads(orgId, REPO)).toEqual([]);
    await store.saveRoad(orgId, REPO, { road: 'engine', proved: null, judgedAt: '2026-12-23T07:00:00+00:00', failures: 0, failedAt: null });
    const at = (iso: string | null) => iso && Date.parse(iso);
    const read = async () => (await store.roads(orgId, REPO)).map((r) => ({ ...r, judgedAt: at(r.judgedAt), failedAt: at(r.failedAt) }));
    expect(await read()).toEqual([{ road: 'engine', proved: null, judgedAt: Date.parse('2026-12-23T07:00:00Z'), failures: 0, failedAt: null }]);

    // Its runs couldn't be read twice in a row; a road never read yet fails too.
    await store.saveRoad(orgId, REPO, { road: 'engine', proved: null, judgedAt: '2026-12-23T07:00:00+00:00', failures: 2, failedAt: '2026-12-23T07:30:00+00:00' });
    await store.saveRoad(orgId, REPO, { road: 'web', proved: null, judgedAt: null, failures: 1, failedAt: '2026-12-23T07:31:00+00:00' });
    expect(await read()).toEqual([
      { road: 'engine', proved: null, judgedAt: Date.parse('2026-12-23T07:00:00Z'), failures: 2, failedAt: Date.parse('2026-12-23T07:30:00Z') },
      { road: 'web', proved: null, judgedAt: null, failures: 1, failedAt: Date.parse('2026-12-23T07:31:00Z') },
    ]);
    // A failure without its time is refused.
    await expect(store.saveRoad(orgId, REPO, { road: 'web', proved: null, judgedAt: null, failures: 1, failedAt: null })).rejects.toMatchObject({ code: '23514' });

    await store.saveRoad(orgId, REPO, {
      road: 'engine',
      proved: { sha: 'a3', seq: 3, runId: 12_000_000_000, runAt: '2026-12-24T08:00:00+00:00' },
      judgedAt: '2026-12-24T08:00:00+00:00',
      failures: 0,
      failedAt: null,
    });
    const [road] = await store.roads(orgId, REPO);
    expect({ ...road!, judgedAt: at(road!.judgedAt), proved: { ...road!.proved!, runAt: Date.parse(road!.proved!.runAt) } }).toEqual({
      road: 'engine',
      proved: { sha: 'a3', seq: 3, runId: 12_000_000_000, runAt: Date.parse('2026-12-24T08:00:00Z') },
      judgedAt: Date.parse('2026-12-24T08:00:00Z'),
      failures: 0,
      failedAt: null,
    });
  });

  it('keeps the commit the walk is stuck on and how many syncs failed on it, as the source is read, and clears it', async () => {
    const store = supabaseCodeEvidenceStore(admin);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stuck = async () => (await supabasePlanSourceStore(admin).sources()).filter((x) => x.orgId === orgId).map((x) => [x.repo, x.walkStuckSha, x.walkStuckFailures]);
    expect(await stuck()).toEqual([
      [REPO, null, 0],
      [OTHER, null, 0],
    ]);
    await store.saveStuck(orgId, REPO, 'a9', 2);
    expect(await stuck()).toEqual([
      [REPO, 'a9', 2],
      [OTHER, null, 0],
    ]);
    // A stuck commit that never failed is refused.
    await expect(store.saveStuck(orgId, REPO, 'a9', 0)).rejects.toMatchObject({ code: '23514' });
    await store.saveStuck(orgId, REPO, null, 0);
    expect((await stuck())[0]).toEqual([REPO, null, 0]);
  });

  it('gives the pull requests still open, and saves them again by number', async () => {
    const store = supabaseCodeEvidenceStore(admin);
    const pull = (number: number, plans: string[], open: boolean) => ({ number, title: `PR ${number}`, headSha: `h${number}`, plans, open, updatedAt: '2026-12-23T09:00:00+00:00' });
    await store.savePulls(orgId, REPO, [pull(371, ['plan-b'], true), pull(372, [], true), pull(300, ['plan-a'], false)]);
    expect((await store.pulls(orgId, REPO)).map((p) => [p.number, p.plans, p.open, p.headSha])).toEqual([
      [371, ['plan-b'], true, 'h371'],
      [372, [], true, 'h372'],
    ]);
    await store.savePulls(orgId, REPO, [pull(372, [], false)]);
    expect((await store.pulls(orgId, REPO)).map((p) => p.number)).toEqual([371]);
  });

  it('says of each plan its last linked commit’s day, the day that one reached beta, and an open pull request', async () => {
    const store = supabaseCodeEvidenceStore(admin);
    await store.addCommits(orgId, REPO, 'develop', [
      // 23:30 UTC is the 24th in Madrid.
      commit('a4', 4, { plans: ['plan-a'], paths: ['apps/engine/c.ts'], committedAt: '2026-12-23T23:30:00+00:00' }),
    ]);
    expect(Object.fromEntries(await store.evidence(orgId, REPO))).toEqual({
      'plan-a': { lastCommitDay: '2026-12-24', reachedDay: null, openPull: false },
      'plan-b': { lastCommitDay: null, reachedDay: null, openPull: true },
    });
    await store.reached(orgId, REPO, ['a4'], '2026-12-24T10:00:00+00:00');
    expect((await store.evidence(orgId, REPO)).get('plan-a')).toEqual({ lastCommitDay: '2026-12-24', reachedDay: '2026-12-24', openPull: false });
    expect(await store.evidence(orgId, OTHER)).toEqual(new Map());
  });

  it('gives the projected tasks that mirror the repo, hidden ones too, and their phase from the branch stored', async () => {
    const record = supabaseRecordStore(admin);
    const file = (repo: string, plan: string, state: string, extra = '') => `titulo: ${plan}\nestado: ${state}\n${extra}fuente: { repo: ${repo}, plan: ${plan}, etapa: ready }\n`;
    const r = fakeRepo({
      'plan/tareas/plan-a.yaml': file(REPO, 'plan-a', 'hecha', 'hecha: 2026-12-20\n'),
      'plan/tareas/plan-b.yaml': file(REPO, 'plan-b', 'por-hacer'),
      'plan/tareas/web.yaml': file(OTHER, 'web', 'por-hacer'),
      'plan/tareas/a-mano.yaml': 'titulo: A mano\nestado: por-hacer\n',
    });
    await projectPlan(record, r.repo, orgId, 'x');

    const rows = await supabaseCodeEvidenceStore(admin).mirroredRows(orgId, REPO);
    expect(rows).toEqual([
      { id: 'plan-a', source: { repo: REPO, plan: 'plan-a', stage: 'ready' }, state: 'done', title: 'plan-a', done: '2026-12-20' },
      { id: 'plan-b', source: { repo: REPO, plan: 'plan-b', stage: 'ready' }, state: 'todo', title: 'plan-b', done: null },
    ]);
    // Their phase: the environment once every linked commit is in beta; the branch written with the commits while one isn't.
    await supabaseCodeEvidenceStore(admin).addCommits(orgId, REPO, 'develop', [commit('a5', 5, { plans: ['plan-b'], paths: ['apps/engine/d.ts'] })]);
    const { data, error } = await admin
      .from('plan_tasks')
      .select('record_id, code_phase')
      .eq('org_id', orgId)
      .order('record_id')
      .returns<Array<{ record_id: string; code_phase: string | null }>>();
    expect(error).toBeNull();
    expect(data!.map((t) => [t.record_id, t.code_phase])).toEqual([
      ['a-mano', null],
      ['plan-a', 'staging'],
      ['plan-b', 'develop'],
      ['web', null],
    ]);
  });

  it('starts a source again: its commits, roads, branch and stuck commit gone; its pull requests, back-off and another source’s kept', async () => {
    const store = supabaseCodeEvidenceStore(admin);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store.saveStuck(orgId, REPO, 'a6', 1);
    await store.saveFailures(orgId, REPO, 2, '2026-12-24T10:00:00+00:00');
    expect(await store.lastSeq(orgId, REPO)).toBe(5);
    expect(await store.roads(orgId, REPO)).not.toEqual([]);

    await store.restart(orgId, REPO);

    expect(await store.lastSeq(orgId, REPO)).toBeNull();
    expect(await store.pending(orgId, REPO)).toEqual([]);
    expect(await store.roads(orgId, REPO)).toEqual([]);
    expect((await store.pulls(orgId, REPO)).map((p) => p.number)).toEqual([371]);
    const [ours] = (await supabasePlanSourceStore(admin).sources()).filter((x) => x.orgId === orgId && x.repo === REPO);
    expect(ours).toMatchObject({ headBranch: null, walkStuckSha: null, walkStuckFailures: 0, evidenceFailures: 2 });
    expect(await store.lastSeq(orgId, OTHER)).toBe(1);
  });
});
