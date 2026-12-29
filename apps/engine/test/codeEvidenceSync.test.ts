import type { PlanSourceRoad } from '@ghostaff/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CodeCommit } from '../src/codeEvidence';
import { planEvidence, syncEvidence } from '../src/codeEvidenceSync';
import type { PlanSourceRow } from '../src/codePlanMirror';
import { fakeCodeHost, type FakeRun } from './fixtures/fakeCodeHost';
import { fakeEvidenceStore } from './fixtures/fakeCodeEvidence';

// A source's code evidence read on the tick (plan «Plan sees the work», slice 2): the branch's first parents walked
// and stored, the open pull requests linked, and the roads to beta followed until each stored commit reaches beta.

afterEach(() => vi.restoreAllMocks());

const ORG = '10000000-0000-0000-0000-000000000001';
const REPO = 'ghostaff-ai/app';
const NOW = new Date('2026-12-24T10:00:00Z');
const HEAD_BRANCH = 'develop';

const ROADS: PlanSourceRoad[] = [
  { name: 'engine', workflow: 'ci.yml', job: 'Deploy', paths: ['apps/engine/', 'packages/', 'supabase/'] },
  { name: 'web', workflow: 'web.yml', job: 'ghostaff.ai', paths: ['apps/web/'] },
];

const source = (over: Partial<PlanSourceRow> = {}): PlanSourceRow => ({
  orgId: ORG,
  repo: REPO,
  plansDir: 'docs/plans',
  shown: false,
  headSha: null,
  branch: null,
  roads: ROADS,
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

const commit = (sha: string, parent: string | null, paths: string[], over: Partial<CodeCommit> = {}): CodeCommit => ({
  sha,
  parents: parent === null ? [] : [parent],
  message: `feat: ${sha}`,
  author: 'jaimerd43',
  date: '2026-12-23T10:00:00Z',
  files: paths.map((path) => ({ path, previous: null })),
  ...over,
});

/** `n` commits on top of `parent`, oldest first, named `<prefix><i>`, each a minute apart back to `last`. */
function chain(prefix: string, n: number, parent: string | null, last = Date.parse('2026-12-24T09:00:00Z')): CodeCommit[] {
  const out: CodeCommit[] = [];
  for (let i = 1; i <= n; i++) {
    out.push(commit(`${prefix}${i}`, i === 1 ? parent : `${prefix}${i - 1}`, ['scripts/x.sh'], { date: new Date(last - (n - i) * 60_000).toISOString() }));
  }
  return out;
}

/** The fake host, counting the commits it was asked for. */
function setup(commits: CodeCommit[] = []) {
  const code = fakeCodeHost({ commits, workflows: { 'ci.yml': [], 'web.yml': [] } });
  const read: string[] = [];
  const commitOf = code.host.commit;
  code.host.commit = async (sha) => {
    read.push(sha);
    return commitOf(sha);
  };
  const ev = fakeEvidenceStore();
  // What the engine said once of a source, kept across its ticks as the server keeps it.
  const said = new Set<string>();
  // The source as the tick reads it, with what the store kept of it: its failures, branch and stuck commit.
  const sync = (head: string, over: Partial<PlanSourceRow> = {}, now = NOW, branch = HEAD_BRANCH) =>
    syncEvidence(
      ev.store,
      code.host,
      source({
        evidenceFailures: ev.state.failures,
        evidenceFailedAt: ev.state.failedAt,
        headBranch: ev.state.headBranch,
        walkStuckSha: ev.state.stuck.sha,
        walkStuckFailures: ev.state.stuck.failures,
        ...over,
      }),
      { branch, sha: head },
      now,
      said,
    );
  return { code, read, ev, said, sync };
}

/** What `log` wrote at that level, as its JSON lines. */
const lines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);

describe('syncEvidence: a source whose roads are not set', () => {
  it('reads nothing of its code and stores nothing, saying so once', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/engine/a.ts', 'docs/plans/ongoing/plan-a.md'])]);
    s.code.state.pulls.push({ number: 7, title: 'PR 7', headSha: 'h7', updatedAt: '2026-12-24T09:00:00Z', files: [{ path: 'apps/web/x.tsx', previous: null }] });
    const asked = [vi.spyOn(s.code.host, 'history'), vi.spyOn(s.code.host, 'openPulls'), vi.spyOn(s.code.host, 'runs')];

    expect(await s.sync('c1', { roads: null })).toEqual({ changed: false });
    expect(await s.sync('c1', { roads: null })).toEqual({ changed: false });
    for (const a of asked) expect(a).not.toHaveBeenCalled();
    expect(s.read).toEqual([]);
    expect(s.ev.state.commits).toEqual([]);
    expect(s.ev.state.pulls.size).toBe(0);
    // Once per engine process, not every minute.
    expect(lines(info)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.unconfigured', orgId: ORG, repo: REPO, reason: 'its roads are not set', refused: [] })]);
  });

  it('reads nothing of a source with a road refused, warning once with the refusals, and again for new ones', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/engine/a.ts', 'docs/plans/ongoing/plan-a.md'])]);
    const asked = [vi.spyOn(s.code.host, 'history'), vi.spyOn(s.code.host, 'openPulls'), vi.spyOn(s.code.host, 'runs')];
    const refused = ['El camino «roto»: `workflow` debe ser el nombre de un archivo .yml o .yaml.'];

    expect(await s.sync('c1', { roads: null, roadsRefused: refused })).toEqual({ changed: false });
    expect(await s.sync('c1', { roads: null, roadsRefused: refused })).toEqual({ changed: false });
    for (const a of asked) expect(a).not.toHaveBeenCalled();
    expect(s.ev.state.commits).toEqual([]);
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.unconfigured', orgId: ORG, repo: REPO, reason: 'a road is refused', refused })]);

    // Another refusal is said again; another source is its own.
    const other = ['El camino «roto» no tiene `job`: el job que despliega.'];
    await s.sync('c1', { roads: null, roadsRefused: other });
    await s.sync('c1', { repo: 'ghostaff-ai/web', roads: null, roadsRefused: other });
    expect(lines(warn).map((l) => [l.repo, l.refused])).toEqual([
      [REPO, refused],
      [REPO, other],
      ['ghostaff-ai/web', other],
    ]);
  });

  it('takes no roads, set so, as nothing deploys: a commit is in beta when walked', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/engine/a.ts', 'docs/plans/ongoing/plan-a.md'])]);
    expect(await s.sync('c1', { roads: [] })).toEqual({ changed: true });
    expect(s.ev.state.commits[0]).toMatchObject({ paths: ['apps/engine/a.ts'], reachedAt: NOW.toISOString(), plans: ['plan-a'] });
  });
});

describe('syncEvidence: the walk', () => {
  it('walks back 30 days the first time, and stores the commits in one call, oldest first, with their links and code paths', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const old = commit('old', null, ['apps/engine/a.ts'], { date: '2026-11-23T10:00:00Z' });
    const linked = commit('a1', 'old', ['apps/engine/src/x.ts', 'docs/plans/ongoing/plan-tab-v2.md'], {
      message: 'feat(engine): plan tab (#356)\n\nbody',
      date: '2026-12-22T23:30:00Z',
    });
    const web = commit('a2', 'a1', ['apps/web/page.tsx'], { author: null });
    const s = setup([old, linked, web]);

    expect(await s.sync('a2')).toEqual({ changed: true });

    expect(s.ev.state.calls.addCommits).toBe(1);
    expect(s.ev.state.headBranch).toBe(HEAD_BRANCH);
    expect(s.ev.state.commits).toEqual([
      {
        sha: 'a1',
        seq: 1,
        committedAt: '2026-12-22T23:30:00Z',
        author: 'jaimerd43',
        message: 'feat(engine): plan tab (#356)',
        pr: 356,
        plans: ['plan-tab-v2'],
        // Its code: the plan's Markdown is none.
        paths: ['apps/engine/src/x.ts'],
        reachedAt: null,
      },
      // GitHub knows no author: stored as nobody.
      { sha: 'a2', seq: 2, committedAt: '2026-12-23T10:00:00Z', author: null, message: 'feat: a2', pr: null, plans: [], paths: ['apps/web/page.tsx'], reachedAt: null },
    ]);
    // Oldest first; the commit older than 30 days is not even read whole: its date is in the history.
    expect(s.read).toEqual(['a1', 'a2']);
  });

  it('reads 100 commits a tick at most, the oldest not stored first, and goes on from them on the next tick', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(chain('c', 250, null));
    const reads: number[] = [];
    for (let tick = 0; tick < 4; tick++) {
      s.read.length = 0;
      await s.sync('c250');
      reads.push(s.read.length);
    }
    expect(reads).toEqual([100, 100, 50, 0]);
    expect(s.ev.state.calls.addCommits).toBe(3);
    expect(s.ev.state.commits.map((c) => [c.sha, c.seq])).toEqual(Array.from({ length: 250 }, (_, i) => [`c${i + 1}`, i + 1]));
  });

  it('walks 500 commits at most the first time, saying no gap, and stores them over the ticks', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(chain('c', 600, null));
    expect(await s.sync('c600')).toEqual({ changed: false });
    // The oldest of the 500 first.
    expect(s.ev.state.commits.map((c) => c.sha)).toEqual(Array.from({ length: 100 }, (_, i) => `c${i + 101}`));
    for (let tick = 0; tick < 4; tick++) await s.sync('c600');
    expect(s.ev.state.commits).toHaveLength(500);
    expect(s.ev.state.commits[0]).toMatchObject({ sha: 'c101', seq: 1 });
    expect(s.ev.state.commits.at(-1)).toMatchObject({ sha: 'c600', seq: 500 });
    expect(lines(warn)).toEqual([]);
  });

  it('stops a later walk at the first commit already stored, numbering on, asking the store once per page', async () => {
    const s = setup(chain('c', 3, null));
    await s.sync('c3');
    s.code.state.commits.push(...chain('d', 2, 'c3'));
    s.read.length = 0;
    const asked = s.ev.state.calls.knownShas ?? 0;

    await s.sync('d2');
    expect(s.read).toEqual(['d1', 'd2']);
    // The head, then the one page that holds d2, d1 and the stored c3.
    expect(s.ev.state.calls.knownShas! - asked).toBe(2);
    expect(s.ev.state.commits.map((c) => [c.sha, c.seq])).toEqual([
      ['c1', 1],
      ['c2', 2],
      ['c3', 3],
      ['d1', 4],
      ['d2', 5],
    ]);

    // The head already stored: nothing is read, nothing stored.
    s.read.length = 0;
    await s.sync('d2');
    expect(s.read).toEqual([]);
    expect(s.ev.state.calls.addCommits).toBe(2);
  });

  it('logs a gap once when a later walk meets no stored commit in 500, and numbers on (a branch rewritten)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(chain('c', 3, null));
    await s.sync('c3');
    // Force-pushed: a history that shares nothing with the one stored.
    s.code.state.commits.push(...chain('r', 501, null));

    const asked = s.ev.state.calls.knownShas ?? 0;
    await s.sync('r501');
    // Once for the head, once per page of 100, once for the commit after the 500th.
    expect(s.ev.state.calls.knownShas! - asked).toBe(7);
    // The oldest 100 of the 500 walked, numbered on.
    expect(s.ev.state.commits).toHaveLength(103);
    expect(s.ev.state.commits.at(3)).toMatchObject({ sha: 'r2', seq: 4 });
    expect(s.ev.state.commits.at(-1)).toMatchObject({ sha: 'r101', seq: 103 });

    for (let tick = 0; tick < 4; tick++) await s.sync('r501');
    expect(s.ev.state.commits).toHaveLength(503);
    expect(s.ev.state.commits.at(-1)).toMatchObject({ sha: 'r501', seq: 503 });
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.gap', orgId: ORG, repo: REPO, head: 'r501', walked: 500 })]);
  });

  it('takes a merge commit’s pull request number, and walks only its first parent', async () => {
    const base = commit('b1', null, ['scripts/x.sh']);
    const side = commit('side', 'b1', ['apps/engine/x.ts']);
    const merge = commit('m1', 'b1', ['apps/engine/x.ts', 'docs/plans/ready/plan-a.md'], {
      parents: ['b1', 'side'],
      message: 'Merge pull request #371 from ghostaff-ai/feat/a\n\nfeat: a',
    });
    const s = setup([base, side, merge]);
    vi.spyOn(console, 'info').mockImplementation(() => {});

    await s.sync('m1');
    expect(s.read).toEqual(['b1', 'm1']);
    expect(s.ev.state.commits.find((c) => c.sha === 'm1')).toMatchObject({ pr: 371, message: 'Merge pull request #371 from ghostaff-ai/feat/a', plans: ['plan-a'] });
  });

  it('cuts a long first line to the 200 characters the database keeps, never in half a character', async () => {
    const long = `feat: ${'a'.repeat(193)}😀 and more`;
    const s = setup([commit('l1', null, ['scripts/x.sh'], { message: long })]);
    await s.sync('l1');
    const stored = s.ev.state.commits[0]!.message;
    expect([...stored].length).toBeLessThanOrEqual(200);
    expect(stored).toBe(`feat: ${'a'.repeat(193)}`);
  });

  it('cuts out a NUL of a first line and an author, which Postgres refuses, and takes no pull request from «(#0)»', async () => {
    const s = setup([commit('n1', null, ['scripts/x.sh'], { message: 'feat: a\u0000b (#0)\n\nbody', author: 'jai\u0000me' })]);
    await s.sync('n1');
    expect(s.ev.state.commits[0]).toMatchObject({ message: 'feat: ab (#0)', author: 'jaime', pr: null });
  });

  it('stores the commits of a batch read before one it can’t read, and reads from that one on the next tick', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(chain('c', 150, null));
    await s.sync('c150');
    expect(s.ev.state.commits).toHaveLength(100);

    // The 50th of the next batch can't be read: the 49 before it were, and are stored.
    const commitOf = s.code.host.commit;
    s.code.host.commit = async (sha) => (sha === 'c150' ? Promise.reject(new Error('GitHub 502 on c150')) : commitOf(sha));
    s.read.length = 0;
    await s.sync('c150');
    expect(s.read).toHaveLength(49);
    expect(s.ev.state.commits.map((c) => c.seq)).toEqual(Array.from({ length: 149 }, (_, i) => i + 1));
    expect(s.ev.state.stuck).toEqual({ sha: 'c150', failures: 1 });
    expect(lines(error)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.failed', step: 'walk', orgId: ORG, repo: REPO, failures: 1 })]);

    // A minute later: only that one is read again, stored, and the walk is stuck no more.
    s.code.host.commit = commitOf;
    s.read.length = 0;
    await s.sync('c150', {}, new Date(NOW.getTime() + 60_000));
    expect(s.read).toEqual(['c150']);
    expect(s.ev.state.commits.map((c) => [c.sha, c.seq]).at(-1)).toEqual(['c150', 150]);
    expect(s.ev.state.stuck).toEqual({ sha: null, failures: 0 });
  });

  it('stores a commit that can’t be read on three syncs in a row from its history, with no plans, waiting on every road', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const poison = commit('c2', 'c1', ['scripts/y.sh', 'docs/plans/ongoing/plan-a.md'], { message: 'feat: veneno (#40)\n\nbody', author: 'alvaro', date: '2026-12-23T11:00:00Z' });
    const s = setup([commit('c1', null, ['scripts/x.sh']), poison, commit('c3', 'c2', ['scripts/z.sh'])]);
    const commitOf = s.code.host.commit;
    s.code.host.commit = async (sha) => (sha === 'c2' ? Promise.reject(new Error('GitHub 502 on c2')) : commitOf(sha));
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

    await s.sync('c3', {}, at(0));
    expect(s.ev.state.commits.map((c) => c.sha)).toEqual(['c1']);
    expect(s.ev.state.stuck).toEqual({ sha: 'c2', failures: 1 });
    // Past the source's back-off each time.
    await s.sync('c3', {}, at(1));
    expect(s.ev.state.stuck).toEqual({ sha: 'c2', failures: 2 });
    expect(lines(error)).toHaveLength(2);

    s.read.length = 0;
    await s.sync('c3', {}, at(3));
    // Its third (refused again, and not counted here): taken from its history entry, and the walk goes on to c3.
    expect(s.read).toEqual(['c3']);
    expect(s.ev.state.commits.slice(1)).toEqual([
      { sha: 'c2', seq: 2, committedAt: '2026-12-23T11:00:00Z', author: 'alvaro', message: 'feat: veneno (#40)', pr: 40, plans: [], paths: null, reachedAt: null },
      expect.objectContaining({ sha: 'c3', seq: 3, paths: ['scripts/z.sh'], reachedAt: at(3).toISOString() }),
    ]);
    expect(s.ev.state.stuck).toEqual({ sha: null, failures: 0 });
    expect(s.ev.state).toMatchObject({ failures: 0, failedAt: null });
    expect(lines(error)).toHaveLength(2);
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.commit.unread', orgId: ORG, repo: REPO, sha: 'c2', failures: 3 })]);

    // Its paths unknown, it waits on every road: the web's proof alone doesn't put it in beta.
    const deployed = (id: number, jobs: NonNullable<FakeRun['jobs']>) => ({ id, sha: 'c3', at: '2026-12-24T11:00:00Z', event: 'push', branch: HEAD_BRANCH, jobs });
    s.code.state.workflows['web.yml']!.push(deployed(60, [{ name: 'ghostaff.ai', conclusion: 'success' }]));
    await s.sync('c3', {}, at(4));
    expect(s.ev.state.commits[1]!.reachedAt).toBeNull();
    s.code.state.workflows['ci.yml']!.push(deployed(61, [{ name: 'Deploy engine', conclusion: 'success' }]));
    await s.sync('c3', {}, at(5));
    expect(s.ev.state.commits[1]!.reachedAt).toBe('2026-12-24T11:00:00Z');
  });

  it('counts the syncs a commit failed on again from one when another commit fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(chain('c', 3, null));
    const commitOf = s.code.host.commit;
    let refused = 'c1';
    s.code.host.commit = async (sha) => (sha === refused ? Promise.reject(new Error(`GitHub 502 on ${sha}`)) : commitOf(sha));
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

    await s.sync('c3', {}, at(0));
    await s.sync('c3', {}, at(1));
    expect(s.ev.state.stuck).toEqual({ sha: 'c1', failures: 2 });

    refused = 'c2';
    await s.sync('c3', {}, at(3));
    expect(s.ev.state.commits.map((c) => c.sha)).toEqual(['c1']);
    expect(s.ev.state.stuck).toEqual({ sha: 'c2', failures: 1 });
  });

  it('starts again on a branch that is not the one its commits were walked on, walking back 30 days, its pull requests kept', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(chain('d', 2, null));
    s.code.state.pulls.push({ number: 7, title: 'PR 7', headSha: 'h7', updatedAt: '2026-12-24T09:00:00Z', files: [{ path: 'apps/web/x.tsx', previous: null }] });
    await s.sync('d2');
    s.ev.state.roads.set('web', { road: 'web', proved: null, judgedAt: '2026-12-24T09:30:00Z', failures: 0, failedAt: null });
    s.ev.state.stuck = { sha: 'd9', failures: 1 };

    // The setting changed to `main`, whose history shares nothing with develop's; its first commit is too old.
    s.code.state.commits.push(commit('m0', null, ['scripts/x.sh'], { date: '2026-11-01T10:00:00Z' }), ...chain('m', 2, 'm0'));
    info.mockClear();
    await s.sync('m2', {}, NOW, 'main');

    expect(s.ev.state.calls.restart).toBe(1);
    expect(s.ev.state.commits.map((c) => [c.sha, c.seq])).toEqual([
      ['m1', 1],
      ['m2', 2],
    ]);
    expect(s.ev.state.headBranch).toBe('main');
    expect(s.ev.state.roads.size).toBe(0);
    expect(s.ev.state.stuck).toEqual({ sha: null, failures: 0 });
    expect([...s.ev.state.pulls.keys()]).toEqual([7]);
    expect(lines(info)).toContainEqual(expect.objectContaining({ message: 'engine.plan.evidence.restarted', orgId: ORG, repo: REPO, from: HEAD_BRANCH, to: 'main' }));

    // On the same branch: never again.
    await s.sync('m2', {}, NOW, 'main');
    expect(s.ev.state.calls.restart).toBe(1);
  });
});

describe('syncEvidence: one step failing', () => {
  it('reads the roads when the pull requests can’t be read, and the pull requests when a road can’t', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/web/a.tsx'])]);
    s.code.state.workflows['web.yml']!.push({ id: 1, sha: 'c1', at: '2026-12-24T08:00:00Z', event: 'push', branch: HEAD_BRANCH, jobs: [{ name: 'ghostaff.ai', conclusion: 'success' }] });
    const openPulls = s.code.host.openPulls;
    s.code.host.openPulls = async () => Promise.reject(new Error('GitHub 502 on pulls'));
    await s.sync('c1');
    expect(s.ev.state.commits[0]!.reachedAt).toBe('2026-12-24T08:00:00Z');

    s.code.host.openPulls = openPulls;
    s.code.state.pulls.push({ number: 7, title: 'PR 7', headSha: 'h7', updatedAt: '2026-12-24T09:00:00Z', files: [{ path: 'apps/web/x.tsx', previous: null }, { path: 'docs/plans/ready/plan-a.md', previous: null }] });
    s.code.state.commits.push(commit('c2', 'c1', ['apps/web/b.tsx']));
    delete s.code.state.workflows['web.yml'];
    // Past the back-off of the first failure.
    await s.sync('c2', {}, new Date(NOW.getTime() + 60_000));
    expect(s.ev.state.pulls.get(7)).toMatchObject({ plans: ['plan-a'], open: true });
    expect(s.ev.state.commits.map((c) => c.sha)).toEqual(['c1', 'c2']);
  });

  it('keeps the pull requests read before one whose files can’t be, and reads only that one again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['scripts/x.sh'])]);
    const pull = (number: number) => ({ number, title: `PR ${number}`, headSha: `h${number}`, updatedAt: '2026-12-24T09:00:00Z', files: [{ path: 'apps/web/x.tsx', previous: null }] });
    s.code.state.pulls.push(pull(1), pull(2), pull(3));
    const files = s.code.host.pullFiles;
    const asked: number[] = [];
    s.code.host.pullFiles = async (n) => {
      asked.push(n);
      return n === 2 ? Promise.reject(new Error('GitHub 502 on files')) : files(n);
    };
    await s.sync('c1');
    expect([...s.ev.state.pulls.keys()]).toEqual([1]);

    s.code.host.pullFiles = async (n) => {
      asked.push(n);
      return files(n);
    };
    await s.sync('c1', {}, new Date(NOW.getTime() + 60_000));
    expect(asked).toEqual([1, 2, 2, 3]);
    expect([...s.ev.state.pulls.keys()].sort()).toEqual([1, 2, 3]);
  });
});

describe('syncEvidence: the back-off', () => {
  it('waits 1, 2, 4 … minutes, 60 at most, after a failed step, and forgets the failures once a sync succeeds', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['scripts/x.sh'])]);
    const openPulls = s.code.host.openPulls;
    const asked = vi.fn(async () => Promise.reject(new Error('GitHub 502 on pulls')));
    s.code.host.openPulls = asked;
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

    await s.sync('c1', {}, at(0));
    expect(s.ev.state).toMatchObject({ failures: 1, failedAt: at(0).toISOString() });
    // A minute after the first failure.
    await s.sync('c1', {}, at(0.5));
    expect(asked).toHaveBeenCalledTimes(1);
    await s.sync('c1', {}, at(1));
    expect(s.ev.state).toMatchObject({ failures: 2, failedAt: at(1).toISOString() });
    // Two after the second.
    await s.sync('c1', {}, at(2));
    expect(asked).toHaveBeenCalledTimes(2);
    await s.sync('c1', {}, at(3));
    expect(asked).toHaveBeenCalledTimes(3);
    expect(s.ev.state.failures).toBe(3);

    // An hour at most, however many failed.
    await s.sync('c1', { evidenceFailures: 30, evidenceFailedAt: at(10).toISOString() }, at(69));
    expect(asked).toHaveBeenCalledTimes(3);

    s.code.host.openPulls = openPulls;
    await s.sync('c1', { evidenceFailures: 30, evidenceFailedAt: at(10).toISOString() }, at(70));
    expect(s.ev.state).toMatchObject({ failures: 0, failedAt: null });
  });

  it('writes no failures on a sync that had none to forget', async () => {
    const s = setup([commit('c1', null, ['scripts/x.sh'])]);
    await s.sync('c1');
    await s.sync('c1');
    expect(s.ev.state.calls.saveFailures).toBeUndefined();
  });
});

describe('syncEvidence: what it says', () => {
  it('says how many calls a sync made and what it stored, but not on a tick that only listed the pull requests', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup(chain('c', 3, null));
    await s.sync('c3');
    // The history's page, the three commits, the open pull requests (no road applies to scripts/).
    expect(lines(info)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.synced', orgId: ORG, repo: REPO, calls: 5, commits: 3 })]);

    // An idle tick: the head is stored and nothing changes. The open pull requests are listed all the same, on every
    // tick, which alone is not worth a line a minute.
    info.mockClear();
    await s.sync('c3');
    expect(lines(info)).toEqual([]);
  });

  it('says it on a tick that only read a road’s runs, storing nothing', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/web/a.tsx'])]);
    await s.sync('c1');
    expect(s.ev.state.commits[0]!.reachedAt).toBeNull();

    info.mockClear();
    await s.sync('c1');
    // The open pull requests, and the web road's runs: none new.
    expect(lines(info)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.synced', calls: 2, pullListCalls: 1, commits: 0, roadsSaved: 0, reached: 0 })]);
  });
});

describe('syncEvidence: the pull requests', () => {
  const pull = (number: number, paths: string[], headSha = `h${number}`) => ({
    number,
    title: `PR ${number}`,
    headSha,
    updatedAt: '2026-12-24T09:00:00Z',
    files: paths.map((path) => ({ path, previous: null })),
  });

  it('links an open one by its files, reads them again only when its head moves, and marks it closed once it is gone', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['scripts/x.sh'])]);
    const files = vi.spyOn(s.code.host, 'pullFiles');
    s.code.state.pulls.push(pull(371, ['apps/engine/x.ts', 'docs/plans/ready/plan-a.md']), pull(372, ['docs/plans/ready/plan-b.md']));

    expect(await s.sync('c1')).toEqual({ changed: true });
    expect([...s.ev.state.pulls.values()]).toEqual([
      { number: 371, title: 'PR 371', headSha: 'h371', plans: ['plan-a'], open: true, updatedAt: '2026-12-24T09:00:00Z' },
      // Markdown only links nothing; kept, so its files are not read again each minute.
      { number: 372, title: 'PR 372', headSha: 'h372', plans: [], open: true, updatedAt: '2026-12-24T09:00:00Z' },
    ]);
    expect((await s.ev.store.evidence(ORG, REPO)).get('plan-a')).toEqual({ lastCommitDay: null, reachedDay: null, openPull: true });

    // Nothing moved: no file is read.
    files.mockClear();
    expect(await s.sync('c1')).toEqual({ changed: false });
    expect(files).not.toHaveBeenCalled();

    // A new commit on the unlinked one links it.
    s.code.state.pulls[1] = pull(372, ['docs/plans/ready/plan-b.md', 'apps/web/x.tsx'], 'h372b');
    expect(await s.sync('c1')).toEqual({ changed: true });
    expect(files.mock.calls).toEqual([[372]]);
    expect(s.ev.state.pulls.get(372)).toMatchObject({ plans: ['plan-b'], headSha: 'h372b', open: true });

    // Closed (merged or not): marked closed, and the plan has no open pull request.
    s.code.state.pulls.splice(0, 1);
    expect(await s.sync('c1')).toEqual({ changed: true });
    expect(s.ev.state.pulls.get(371)).toMatchObject({ open: false, plans: ['plan-a'] });
    expect((await s.ev.store.evidence(ORG, REPO)).get('plan-a')).toBeUndefined();
  });
});

describe('syncEvidence: the roads', () => {
  /** The web road's job, deployed. */
  const WEB = [{ name: 'ghostaff.ai', conclusion: 'success' }];
  const run = (id: number, sha: string, at: string, jobs: NonNullable<FakeRun['jobs']> = WEB, event = 'push') => ({
    id,
    sha,
    at,
    event,
    branch: HEAD_BRANCH,
    jobs,
  });

  it('reaches a road later, when a run on the commit or after proves it, and never by a run whose matching jobs were skipped', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = setup([
      commit('c1', null, ['apps/engine/a.ts', 'docs/plans/ongoing/plan-a.md'], { date: '2026-12-22T10:00:00Z' }),
      commit('c2', 'c1', ['apps/engine/b.ts']),
    ]);
    await s.sync('c2');
    expect(s.ev.state.commits.map((c) => c.reachedAt)).toEqual([null, null]);

    // Its Deploy job skipped (a run that deployed nothing), and a failed one: nothing proven.
    s.code.state.workflows['ci.yml']!.push(
      run(10, 'c1', '2026-12-23T11:00:00Z', [
        { name: 'Test', conclusion: 'success' },
        { name: 'Deploy engine', conclusion: 'skipped' },
      ]),
      run(11, 'c2', '2026-12-23T12:00:00Z', [{ name: 'Deploy engine', conclusion: 'failure' }]),
    );
    await s.sync('c2');
    expect(s.ev.state.roads.get('engine')).toEqual({ road: 'engine', proved: null, judgedAt: '2026-12-23T12:00:00Z', failures: 0, failedAt: null });
    expect(s.ev.state.commits.map((c) => c.reachedAt)).toEqual([null, null]);
    expect((await s.ev.store.evidence(ORG, REPO)).get('plan-a')).toEqual({ lastCommitDay: '2026-12-22', reachedDay: null, openPull: false });

    // The next deploy, on c2, proves it for both.
    s.code.state.workflows['ci.yml']!.push(run(12, 'c2', '2026-12-24T08:00:00Z', [{ name: 'Deploy engine', conclusion: 'success' }]));
    await s.sync('c2');
    expect(s.ev.state.roads.get('engine')).toEqual({
      road: 'engine',
      proved: { sha: 'c2', seq: 2, runId: 12, runAt: '2026-12-24T08:00:00Z' },
      judgedAt: '2026-12-24T08:00:00Z',
      failures: 0,
      failedAt: null,
    });
    expect(s.ev.state.commits.map((c) => c.reachedAt)).toEqual(['2026-12-24T08:00:00Z', '2026-12-24T08:00:00Z']);
    expect((await s.ev.store.evidence(ORG, REPO)).get('plan-a')).toEqual({ lastCommitDay: '2026-12-22', reachedDay: '2026-12-24', openPull: false });
  });

  it('asks a road’s step of its jobs: a job that succeeded without shipping proves nothing, and says which step', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const roads = [{ name: 'app', workflow: 'web.yml', job: 'Beta (', step: 'Publish over the air', paths: ['apps/mobile/'] }];
    const beta = (conclusion: string) => [{ name: 'Beta (ios)', conclusion: 'success', steps: [{ name: 'Publish over the air', conclusion }] }];
    const s = setup([commit('c1', null, ['apps/mobile/a.tsx'])]);
    s.code.state.workflows['web.yml']!.push(run(20, 'c1', '2026-12-24T08:00:00Z', beta('skipped')));
    await s.sync('c1', { roads });
    expect(s.ev.state.commits[0]!.reachedAt).toBeNull();
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.road.unproven', road: 'app', job: 'Beta (', step: 'Publish over the air', runs: [20] })]);

    s.code.state.workflows['web.yml']!.push(run(21, 'c1', '2026-12-24T09:00:00Z', beta('success')));
    await s.sync('c1', { roads });
    expect(s.ev.state.commits[0]!.reachedAt).toBe('2026-12-24T09:00:00Z');
  });

  it('never moves a road back on a later re-run of older code, and reads no run once nothing waits', async () => {
    const s = setup([commit('c1', null, ['apps/web/a.tsx']), commit('c2', 'c1', ['apps/web/b.tsx'])]);
    s.code.state.workflows['web.yml']!.push(run(20, 'c2', '2026-12-24T08:00:00Z'));
    await s.sync('c2');
    expect(s.ev.state.roads.get('web')!.proved).toMatchObject({ sha: 'c2', seq: 2, runId: 20 });

    // A new commit waits, and the only newer run re-ran c1's deploy.
    s.code.state.commits.push(commit('c3', 'c2', ['apps/web/c.tsx']));
    s.code.state.workflows['web.yml']!.push(run(21, 'c1', '2026-12-24T09:00:00Z'));
    await s.sync('c3');
    expect(s.ev.state.roads.get('web')!.proved).toMatchObject({ sha: 'c2', seq: 2, runId: 20 });
    expect(s.ev.state.commits.map((c) => [c.sha, c.reachedAt])).toEqual([
      ['c1', '2026-12-24T08:00:00Z'],
      ['c2', '2026-12-24T08:00:00Z'],
      ['c3', null],
    ]);

    // A run on a commit that was never walked proves nothing.
    s.code.state.workflows['web.yml']!.push(run(22, 'elsewhere', '2026-12-24T09:30:00Z'));
    await s.sync('c3');
    expect(s.ev.state.commits.at(-1)!.reachedAt).toBeNull();

    s.code.state.workflows['web.yml']!.push(run(23, 'c3', '2026-12-24T09:40:00Z'));
    await s.sync('c3');
    expect(s.ev.state.commits.at(-1)!.reachedAt).toBe('2026-12-24T09:40:00Z');

    const runs = vi.spyOn(s.code.host, 'runs');
    await s.sync('c3');
    expect(runs).not.toHaveBeenCalled();
  });

  it('puts a commit no road applies to in beta when it is walked, reading no run', async () => {
    const s = setup([commit('c1', null, ['scripts/deploy.sh', 'docs/plans/ongoing/plan-a.md'])]);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const runs = vi.spyOn(s.code.host, 'runs');
    await s.sync('c1');
    expect(s.ev.state.commits[0]).toMatchObject({ paths: ['scripts/deploy.sh'], reachedAt: NOW.toISOString(), plans: ['plan-a'] });
    expect(runs).not.toHaveBeenCalled();
  });

  it('judges each run once: a job road reads a run’s jobs once, and says once that a run proved nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/engine/a.ts'])]);
    s.code.state.workflows['ci.yml']!.push(run(10, 'c1', '2026-12-24T08:00:00Z', [{ name: 'Deploy engine', conclusion: 'skipped' }]));
    const jobs = vi.spyOn(s.code.host, 'jobs');

    await s.sync('c1');
    await s.sync('c1');
    await s.sync('c1');
    expect(jobs.mock.calls).toEqual([[10]]);
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.road.unproven', orgId: ORG, repo: REPO, road: 'engine', runs: [10] })]);
    expect(s.ev.state.commits[0]!.reachedAt).toBeNull();

    // A new run is judged, and only it.
    s.code.state.workflows['ci.yml']!.push(run(11, 'c1', '2026-12-24T09:00:00Z', [{ name: 'Deploy engine', conclusion: 'success' }]));
    await s.sync('c1');
    expect(jobs.mock.calls).toEqual([[10], [11]]);
    expect(s.ev.state.commits[0]!.reachedAt).toBe('2026-12-24T09:00:00Z');
    expect(lines(warn)).toHaveLength(1);
  });

  it('reads no run of a road every waiting commit was already reached by', async () => {
    const s = setup([commit('c1', null, ['apps/engine/a.ts', 'apps/web/a.tsx'])]);
    s.code.state.workflows['web.yml']!.push(run(20, 'c1', '2026-12-24T08:00:00Z'));
    await s.sync('c1');
    expect(s.ev.state.roads.get('web')!.proved).toMatchObject({ sha: 'c1' });
    expect(s.ev.state.commits[0]!.reachedAt).toBeNull();

    const runs = vi.spyOn(s.code.host, 'runs');
    await s.sync('c1');
    expect(runs.mock.calls).toEqual([['ci.yml', HEAD_BRANCH]]);
  });

  it('holds no commit back on a road gone from the settings', async () => {
    const s = setup([commit('c1', null, ['apps/engine/a.ts', 'apps/web/a.tsx']), commit('c2', 'c1', ['apps/engine/b.ts'])]);
    await s.sync('c2');
    expect(s.ev.state.commits.map((c) => [c.sha, c.reachedAt])).toEqual([
      ['c1', null],
      ['c2', null],
    ]);

    // The engine's road is taken out of the settings: c1 waits on the web's only, c2 on none.
    s.code.state.workflows['web.yml']!.push(run(20, 'c1', '2026-12-24T08:00:00Z'));
    const runs = vi.spyOn(s.code.host, 'runs');
    await s.sync('c2', { roads: ROADS.filter((r) => r.name !== 'engine') });
    expect(s.ev.state.commits.map((c) => [c.sha, c.reachedAt])).toEqual([
      ['c1', '2026-12-24T08:00:00Z'],
      ['c2', NOW.toISOString()],
    ]);
    expect(runs.mock.calls).toEqual([['web.yml', HEAD_BRANCH]]);
  });

  it('dates each commit by the earliest run that proved its road at it or after, not the newest (a first walk)', async () => {
    const s = setup([commit('c1', null, ['apps/web/a.tsx']), commit('c2', 'c1', ['apps/web/b.tsx']), commit('c3', 'c2', ['apps/web/c.tsx'])]);
    s.code.state.workflows['web.yml']!.push(run(40, 'c1', '2026-12-20T08:00:00Z'), run(41, 'c3', '2026-12-23T08:00:00Z'));
    await s.sync('c3');
    expect(s.ev.state.commits.map((c) => [c.sha, c.reachedAt])).toEqual([
      ['c1', '2026-12-20T08:00:00Z'],
      ['c2', '2026-12-23T08:00:00Z'],
      ['c3', '2026-12-23T08:00:00Z'],
    ]);
    expect(s.ev.state.roads.get('web')).toEqual({
      road: 'web',
      proved: { sha: 'c3', seq: 3, runId: 41, runAt: '2026-12-23T08:00:00Z' },
      judgedAt: '2026-12-23T08:00:00Z',
      failures: 0,
      failedAt: null,
    });
  });

  it('takes no run of a pull request as proof, and reads none of its jobs, whatever branch it names', async () => {
    const s = setup([commit('c1', null, ['apps/web/a.tsx'])]);
    s.code.state.workflows['web.yml']!.push(run(50, 'c1', '2026-12-24T08:00:00Z', WEB, 'pull_request'), run(51, 'c1', '2026-12-24T08:10:00Z', WEB, 'pull_request_target'));
    const jobs = vi.spyOn(s.code.host, 'jobs');
    await s.sync('c1');
    expect(s.ev.state.commits[0]!.reachedAt).toBeNull();
    expect(jobs).not.toHaveBeenCalled();

    s.code.state.workflows['web.yml']!.push(run(52, 'c1', '2026-12-24T09:00:00Z'));
    await s.sync('c1');
    expect(s.ev.state.commits[0]!.reachedAt).toBe('2026-12-24T09:00:00Z');
    expect(jobs.mock.calls).toEqual([[52]]);
  });

  it('applies a road added after a commit was walked to it while it waits', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = ROADS.filter((r) => r.name === 'engine');
    const mobile: PlanSourceRoad = { name: 'app', workflow: 'web.yml', job: 'Beta (', paths: ['apps/mobile/'] };
    const s = setup([commit('c1', null, ['apps/engine/a.ts', 'apps/mobile/a.tsx'])]);
    await s.sync('c1', { roads: engine });
    expect(s.ev.state.commits[0]).toMatchObject({ paths: ['apps/engine/a.ts', 'apps/mobile/a.tsx'], reachedAt: null });

    // The app's road is set, then the engine deploys c1: it waits on the app's still.
    s.code.state.workflows['ci.yml']!.push(run(70, 'c1', '2026-12-24T08:00:00Z', [{ name: 'Deploy engine', conclusion: 'success' }]));
    await s.sync('c1', { roads: [...engine, mobile] });
    expect(s.ev.state.roads.get('engine')!.proved).toMatchObject({ sha: 'c1' });
    expect(s.ev.state.commits[0]!.reachedAt).toBeNull();

    s.code.state.workflows['web.yml']!.push(run(71, 'c1', '2026-12-24T09:00:00Z', [{ name: 'Beta (ios)', conclusion: 'success' }]));
    await s.sync('c1', { roads: [...engine, mobile] });
    expect(s.ev.state.commits[0]!.reachedAt).toBe('2026-12-24T09:00:00Z');
  });

  it('keeps a commit in beta when a road that would apply to it is added', async () => {
    const s = setup([commit('c1', null, ['apps/mobile/a.tsx'])]);
    await s.sync('c1');
    expect(s.ev.state.commits[0]!.reachedAt).toBe(NOW.toISOString());

    const runs = vi.spyOn(s.code.host, 'runs');
    await s.sync('c1', { roads: [...ROADS, { name: 'app', workflow: 'web.yml', job: 'Beta (', paths: ['apps/mobile/'] }] });
    expect(s.ev.state.commits[0]!.reachedAt).toBe(NOW.toISOString());
    expect(runs).not.toHaveBeenCalled();
  });

  it('logs a road whose runs can’t be read and follows the others', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/web/a.tsx', 'apps/engine/a.ts'])]);
    delete s.code.state.workflows['ci.yml'];
    s.code.state.workflows['web.yml']!.push(run(30, 'c1', '2026-12-24T08:00:00Z'));

    await s.sync('c1');
    expect(s.ev.state.roads.get('web')!.proved).toMatchObject({ sha: 'c1' });
    expect(s.ev.state.roads.get('engine')).toEqual({ road: 'engine', proved: null, judgedAt: null, failures: 1, failedAt: NOW.toISOString() });
    expect(s.ev.state.commits[0]!.reachedAt).toBeNull();
    expect(lines(warn)).toEqual([expect.objectContaining({ message: 'engine.plan.evidence.runs.failed', orgId: ORG, repo: REPO, road: 'engine', failures: 1, retryInMinutes: 1 })]);
  });

  it('backs off a road whose workflow GitHub refuses, alone: the walk and the pull requests go on, and the source does not', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/engine/a.ts'])]);
    const ci = s.code.state.workflows['ci.yml']!;
    delete s.code.state.workflows['ci.yml'];
    const runs = vi.spyOn(s.code.host, 'runs');
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

    await s.sync('c1', {}, at(0));
    expect(s.ev.state.roads.get('engine')).toMatchObject({ failures: 1, failedAt: at(0).toISOString() });
    // The source's evidence did not fail.
    expect(s.ev.state.calls.saveFailures).toBeUndefined();

    // Half a minute later: a new commit is walked and a pull request linked, and the road is not asked.
    s.code.state.commits.push(commit('c2', 'c1', ['apps/engine/b.ts']));
    s.code.state.pulls.push({ number: 7, title: 'PR 7', headSha: 'h7', updatedAt: '2026-12-24T09:00:00Z', files: [{ path: 'apps/web/x.tsx', previous: null }, { path: 'docs/plans/ready/plan-a.md', previous: null }] });
    runs.mockClear();
    await s.sync('c2', {}, at(0.5));
    expect(s.ev.state.commits.map((c) => c.sha)).toEqual(['c1', 'c2']);
    expect(s.ev.state.pulls.get(7)).toMatchObject({ plans: ['plan-a'] });
    expect(runs).not.toHaveBeenCalled();

    // A minute after its first failure it is asked again, and waits two.
    await s.sync('c2', {}, at(1));
    expect(runs).toHaveBeenCalledTimes(1);
    expect(s.ev.state.roads.get('engine')).toMatchObject({ failures: 2, failedAt: at(1).toISOString() });
    await s.sync('c2', {}, at(2.5));
    expect(runs).toHaveBeenCalledTimes(1);

    // Read again: its failures are forgotten, and its run puts both in beta.
    s.code.state.workflows['ci.yml'] = [...ci, run(80, 'c2', '2026-12-24T10:30:00Z', [{ name: 'Deploy engine', conclusion: 'success' }])];
    await s.sync('c2', {}, at(3));
    expect(s.ev.state.roads.get('engine')).toMatchObject({ failures: 0, failedAt: null, proved: { sha: 'c2', runId: 80 } });
    expect(s.ev.state.commits.map((c) => c.reachedAt)).toEqual(['2026-12-24T10:30:00Z', '2026-12-24T10:30:00Z']);
    expect(s.ev.state.calls.saveFailures).toBeUndefined();
  });

  it('forgets a road’s failures on a read that finds no new run', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = setup([commit('c1', null, ['apps/engine/a.ts'])]);
    s.ev.state.roads.set('engine', { road: 'engine', proved: null, judgedAt: null, failures: 3, failedAt: '2026-12-24T09:00:00Z' });
    await s.sync('c1');
    expect(s.ev.state.roads.get('engine')).toEqual({ road: 'engine', proved: null, judgedAt: null, failures: 0, failedAt: null });
  });
});

describe('planEvidence', () => {
  it('gives each plan its last linked commit’s day and the day that one reached beta, cut in Madrid, and whether a pull request is open', () => {
    const c = (seq: number, plans: string[], committedAt: string, reachedAt: string | null) => ({ seq, plans, committedAt, reachedAt });
    const got = planEvidence(
      [
        c(2, ['plan-a', 'plan-b'], '2026-12-22T23:30:00+00:00', '2026-12-23T08:00:00+00:00'),
        c(1, ['plan-a'], '2026-12-20T10:00:00+00:00', '2026-12-20T12:00:00+00:00'),
        c(3, ['plan-b'], '2026-12-23T10:00:00+00:00', null),
      ],
      [
        { plans: ['plan-c'], open: true },
        { plans: ['plan-a'], open: false },
      ],
    );
    expect(Object.fromEntries(got)).toEqual({
      // 23:30 UTC is already the 23rd in Madrid.
      'plan-a': { lastCommitDay: '2026-12-23', reachedDay: '2026-12-23', openPull: false },
      'plan-b': { lastCommitDay: '2026-12-23', reachedDay: null, openPull: false },
      'plan-c': { lastCommitDay: null, reachedDay: null, openPull: true },
    });
  });
});
