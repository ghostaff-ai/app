import { describe, expect, it } from 'vitest';
import type { PlanSourceRoad } from '@ghostaff/shared';
import { readPlanTask, writePlanTask } from '@ghostaff/shared/record';
import { codePaths, commitLinks, commitPr, evidenceChanges, inBeta, proves, roadReachedAt, roadsFor, withEvidence, type CodeCommit, type PlanEvidence, type RoadRun } from '../src/codeEvidence';
import type { MirrorChange, MirroredTask } from '../src/codePlans';

// The code behind a mirrored task (plan «Plan sees the work», slice 2): which plans a commit is linked to, which
// roads to beta apply to it and when it got there, and what that says about the task's state.

const PLANS_DIR = 'docs/plans';

const files = (...paths: string[]): CodeCommit['files'] => paths.map((path) => ({ path, previous: null }));
const links = (...paths: string[]) => commitLinks(files(...paths), PLANS_DIR);

describe('commitLinks', () => {
  it('links a commit that changes code and a plan’s file, in any of its folders', () => {
    for (const folder of ['ideas', 'ready', 'ongoing', 'ongoing/soak']) {
      expect(links('src/a.ts', `docs/plans/${folder}/x.md`), folder).toEqual({ plans: ['x'], code: true });
    }
  });

  it('links nothing from a Markdown-only commit', () => {
    expect(links('docs/plans/ongoing/x.md', 'README.md')).toEqual({ plans: [], code: false });
  });

  it('says a commit with code and no plan file is code', () => {
    expect(links('src/a.ts', 'docs/plans/README.md', 'docs/other/ready/y.md', 'other/docs/plans/ready/z.md', 'docs/plans-old/ready/w.md')).toEqual({ plans: [], code: true });
  });

  it('links a renamed plan file by its old name too', () => {
    expect(commitLinks([...files('src/a.ts'), { path: 'docs/plans/ongoing/nuevo.md', previous: 'docs/plans/ready/viejo.md' }], PLANS_DIR)).toEqual({ plans: ['nuevo', 'viejo'], code: true });
  });

  it('takes a file renamed from code to Markdown as a change of code', () => {
    expect(commitLinks([{ path: 'notas.md', previous: 'src/a.ts' }, ...files('docs/plans/ready/x.md')], PLANS_DIR)).toEqual({ plans: ['x'], code: true });
  });

  it('links every plan a commit touches, sorted and without repeats', () => {
    expect(commitLinks([{ path: 'docs/plans/ongoing/soak/b.md', previous: 'docs/plans/ongoing/b.md' }, ...files('src/a.ts', 'docs/plans/ready/a.md')], PLANS_DIR).plans).toEqual(['a', 'b']);
  });

  it('leaves out a name that is no record id', () => {
    expect(links('src/a.ts', 'docs/plans/ready/Plan_X.md', 'docs/plans/ready/diseño.md', `docs/plans/ready/${'a'.repeat(81)}.md`).plans).toEqual([]);
  });

  it('finds the plan’s file in a long list', () => {
    const many = Array.from({ length: 700 }, (_, i) => `src/${i}.ts`);
    expect(links(...many, 'docs/plans/ongoing/x.md').plans).toEqual(['x']);
  });
});

describe('commitPr', () => {
  it('reads a merge commit’s pull request', () => {
    expect(commitPr('Merge pull request #356 from ghostaff-ai/feat/x\n\nfeat: x')).toBe(356);
  });

  it('reads a squash commit’s pull request, at the end of its first line', () => {
    expect(commitPr('feat: the plan (#12)\r\n\nbody')).toBe(12);
    expect(commitPr('Revert "feat: x (#3)" (#5)')).toBe(5);
  });

  it('is null for anything else', () => {
    for (const message of ['feat: x', 'fix: see #4', 'fix: (#4) again', 'feat: x\n\nMerge pull request #4', 'feat: x\n\n(#4)']) {
      expect(commitPr(message), message).toBeNull();
    }
  });

  it('reads a number up to the largest a pull request’s column holds', () => {
    expect(commitPr('feat: x (#2147483647)')).toBe(2_147_483_647);
    expect(commitPr('Merge pull request #2147483647 from a/b')).toBe(2_147_483_647);
  });

  it('is null for what is no pull request’s number: zero, a leading zero, or too large', () => {
    for (const number of ['0', '01', '2147483648', '99999999999']) {
      expect(commitPr(`feat: x (#${number})`), number).toBeNull();
      expect(commitPr(`Merge pull request #${number} from a/b`), number).toBeNull();
    }
  });
});

describe('codePaths', () => {
  it('gives the changed paths that are not Markdown, a renamed file’s old one too', () => {
    expect(codePaths([...files('src/a.ts', 'README.md'), { path: 'notas.md', previous: 'src/b.ts' }, { path: 'src/d.ts', previous: 'src/c.ts' }])).toEqual(['src/a.ts', 'src/b.ts', 'src/d.ts', 'src/c.ts']);
  });
});

const road = (name: string, ...paths: string[]): PlanSourceRoad => ({ name, workflow: 'ci.yml', job: 'Deploy', paths });
const ROADS = [road('engine', 'apps/engine/', 'packages/'), road('app', 'apps/mobile/', 'packages/shared/'), road('web', 'apps/web/')];

describe('roadsFor', () => {
  it('applies the roads whose path prefixes a changed path starts with', () => {
    expect(roadsFor(['apps/engine/src/a.ts'], ROADS)).toEqual(['engine']);
    expect(roadsFor(['packages/shared/src/a.ts', 'apps/web/a.ts'], ROADS)).toEqual(['engine', 'app', 'web']);
    expect(roadsFor(['scripts/a.mjs', 'x/apps/web/a.ts'], ROADS)).toEqual([]);
  });

  it('applies every road when the paths are unknown', () => {
    expect(roadsFor(null, ROADS)).toEqual(['engine', 'app', 'web']);
    expect(roadsFor(null, [])).toEqual([]);
  });
});

const job = (name: string, conclusion: string | null, steps: RoadRun['jobs'][number]['steps'] = []) => ({ name, conclusion, steps });
const run = (id: number, sha: string, over: Partial<RoadRun> = {}): RoadRun => ({
  id,
  sha,
  at: `2026-12-${10 + id}T10:00:00Z`,
  event: 'push',
  jobs: [job('Deploy engine', 'success')],
  ...over,
});

describe('proves', () => {
  it('asks every matching job to have succeeded, whatever the run says of itself', () => {
    expect(proves(run(1, 'a', { jobs: [job('Beta (ios)', 'success'), job('Beta (android)', 'success')] }))).toBe(true);
    expect(proves(run(2, 'b', { jobs: [job('Beta (ios)', 'success'), job('Beta (android)', 'failure')] }))).toBe(false);
    expect(proves(run(3, 'c', { jobs: [job('Deploy engine', null)] }))).toBe(false);
  });

  it('is not a run whose matching jobs were all skipped, or that has none', () => {
    expect(proves(run(1, 'a', { jobs: [job('Beta (ios)', 'skipped'), job('Beta (android)', 'skipped')] }))).toBe(false);
    expect(proves(run(2, 'b', { jobs: [] }))).toBe(false);
  });

  it('is never a run of a pull request: it deploys nothing, whatever branch it names', () => {
    expect(proves(run(1, 'a', { event: 'pull_request' }))).toBe(false);
    expect(proves(run(2, 'b', { event: 'pull_request_target' }))).toBe(false);
    expect(proves(run(3, 'c', { event: 'workflow_dispatch' }))).toBe(true);
  });

  const SHIP = 'Publish over the air';
  const shipping = (name: string, conclusion: string | null) => job(name, 'success', [{ name: 'Set up job', conclusion: 'success' }, { name: SHIP, conclusion }]);

  it('asks the named step to have succeeded in each matching job', () => {
    expect(proves(run(1, 'a', { jobs: [shipping('Beta (ios)', 'success'), shipping('Beta (android)', 'success')] }), SHIP)).toBe(true);
  });

  it('is not a run whose job succeeded with the step skipped or failed', () => {
    for (const conclusion of ['skipped', 'failure', null]) {
      expect(proves(run(1, 'a', { jobs: [shipping('Beta (ios)', 'success'), shipping('Beta (android)', conclusion)] }), SHIP), String(conclusion)).toBe(false);
    }
  });

  it('is not a run with a matching job that lacks the step, by its exact name', () => {
    expect(proves(run(1, 'a', { jobs: [shipping('Beta (ios)', 'success'), job('Beta (android)', 'success', [{ name: `${SHIP} (dry run)`, conclusion: 'success' }])] }), SHIP)).toBe(false);
    expect(proves(run(2, 'b', { jobs: [] }), SHIP)).toBe(false);
  });

  it('still asks the job itself to have succeeded, and no pull request’s run', () => {
    expect(proves(run(1, 'a', { jobs: [job('Beta (ios)', 'failure', [{ name: SHIP, conclusion: 'success' }])] }), SHIP)).toBe(false);
    expect(proves(run(2, 'b', { event: 'pull_request', jobs: [shipping('Beta (ios)', 'success')] }), SHIP)).toBe(false);
  });
});

describe('roadReachedAt', () => {
  const proof = (seq: number, at: string) => ({ seq, at });

  it('is the earliest run that proved the road at the commit or after, not the last', () => {
    const proofs = [proof(3, '2026-12-22T10:00:00Z'), proof(1, '2026-12-20T10:00:00Z'), proof(5, '2026-12-24T10:00:00Z')];
    expect(roadReachedAt(1, proofs)).toBe('2026-12-20T10:00:00Z');
    expect(roadReachedAt(2, proofs)).toBe('2026-12-22T10:00:00Z');
    expect(roadReachedAt(5, proofs)).toBe('2026-12-24T10:00:00Z');
  });

  it('takes a run on a later commit that completed before one on the commit itself', () => {
    expect(roadReachedAt(2, [proof(2, '2026-12-23T10:00:00Z'), proof(4, '2026-12-22T10:00:00Z')])).toBe('2026-12-22T10:00:00Z');
  });

  it('is null while no run proved it at the commit or after', () => {
    expect(roadReachedAt(6, [proof(5, '2026-12-24T10:00:00Z')])).toBeNull();
    expect(roadReachedAt(1, [])).toBeNull();
  });
});

describe('inBeta', () => {
  const WALKED = '2026-12-24T09:00:00Z';
  const reached = new Map([
    ['engine', { seq: 5, at: '2026-12-20T10:00:00Z' }],
    ['app', { seq: 7, at: '2026-12-22T10:00:00Z' }],
  ]);

  it('is when the last of its roads reached it, at its commit or a later one', () => {
    expect(inBeta({ seq: 5, roads: ['app', 'engine'] }, reached, WALKED)).toBe('2026-12-22T10:00:00Z');
    expect(inBeta({ seq: 4, roads: ['engine'] }, reached, WALKED)).toBe('2026-12-20T10:00:00Z');
  });

  it('is null while one of its roads is behind it or was never reached', () => {
    expect(inBeta({ seq: 6, roads: ['engine', 'app'] }, reached, WALKED)).toBeNull();
    expect(inBeta({ seq: 1, roads: ['engine', 'web'] }, reached, WALKED)).toBeNull();
  });

  it('is when it was walked for a commit no road applies to', () => {
    expect(inBeta({ seq: 9, roads: [] }, reached, WALKED)).toBe(WALKED);
  });
});

const REPO = 'ghostaff-ai/app';
const task = (name: string, over: Partial<MirroredTask> & { stage?: MirroredTask['source']['stage'] } = {}): MirroredTask => {
  const { stage = 'ready', ...rest } = over;
  return { id: name, title: `Plan ${name}`, state: 'todo', done: null, source: { repo: REPO, plan: name, stage }, ...rest };
};
const proof = (over: Partial<PlanEvidence> = {}): PlanEvidence => ({ lastCommitDay: null, reachedDay: null, openPull: false, ...over });
const changes = (tasks: MirroredTask[], evidence: Record<string, PlanEvidence>) => evidenceChanges(tasks, new Map(Object.entries(evidence)));

describe('evidenceChanges', () => {
  it('starts a todo task with a linked commit, its plan still in ready/', () => {
    expect(changes([task('x')], { x: proof({ lastCommitDay: '2026-12-20' }) })).toEqual([{ kind: 'update', id: 'x', file: { state: 'doing' } }]);
  });

  it('starts a todo task with a linked open pull request', () => {
    expect(changes([task('x')], { x: proof({ openPull: true }) })).toEqual([{ kind: 'update', id: 'x', file: { state: 'doing' } }]);
  });

  it('starts at once the task of a plan that had code while in ideas/', () => {
    expect(links('src/a.ts', 'docs/plans/ideas/x.md').plans).toEqual(['x']);
    expect(changes([task('x')], { x: proof({ lastCommitDay: '2026-12-01' }) })).toEqual([{ kind: 'update', id: 'x', file: { state: 'doing' } }]);
  });

  it('leaves a task without linked code or pull request as it is', () => {
    expect(changes([task('x'), task('y', { state: 'doing' }), task('z', { state: 'done', done: '2026-12-01' })], { x: proof() })).toEqual([]);
  });

  it('demotes no task en marcha', () => {
    expect(changes([task('x', { state: 'doing' })], { x: proof({ lastCommitDay: '2026-12-20', reachedDay: '2026-12-21' }) })).toEqual([]);
  });

  it('reopens a done task on a commit of a later day, taking its done day away', () => {
    const out = changes([task('x', { state: 'done', done: '2026-12-20' })], { x: proof({ lastCommitDay: '2026-12-21' }) });
    expect(out).toEqual([{ kind: 'update', id: 'x', file: { state: 'doing', done: null } }]);
    const before = writePlanTask(null, { title: 'x', state: 'done', done: '2026-12-20' });
    expect(readPlanTask(writePlanTask(before, out[0]!.file))).toMatchObject({ state: 'doing', done: null });
  });

  it('keeps a done task done on a commit of the same day or before', () => {
    for (const lastCommitDay of ['2026-12-20', '2026-12-19']) {
      expect(changes([task('x', { state: 'done', done: '2026-12-20' })], { x: proof({ lastCommitDay }) })).toEqual([]);
    }
  });

  it('keeps a done task done on an open pull request, or without a day to compare', () => {
    expect(changes([task('x', { state: 'done', done: '2026-12-20' })], { x: proof({ openPull: true }) })).toEqual([]);
    expect(changes([task('x', { state: 'done' })], { x: proof({ lastCommitDay: '2026-12-21' }) })).toEqual([]);
  });

  it('leaves a retired task to the mirror', () => {
    const evidence = { x: proof({ lastCommitDay: '2026-12-21', openPull: true }) };
    expect(changes([task('x', { stage: 'retirado' }), task('x', { id: 'y', stage: 'retirado', state: 'done', done: '2026-12-20' })], evidence)).toEqual([]);
  });

  it('gives its changes in the order of the plans’ names', () => {
    const evidence = { a: proof({ openPull: true }), b: proof({ openPull: true }) };
    expect(changes([task('b'), task('a')], evidence).map((c) => c.id)).toEqual(['a', 'b']);
  });
});

describe('withEvidence', () => {
  it('writes the evidence’s change over the mirror’s update of the same task, keeping what the mirror wrote', () => {
    // The plan was renamed in its file: the mirror retitles its task; its code starts it.
    const mirror: MirrorChange[] = [{ kind: 'update', id: 'x', file: { title: 'Plan x, renamed' } }];
    expect(withEvidence(mirror, [task('x')], new Map([['x', proof({ lastCommitDay: '2026-12-20' })]]))).toEqual([
      { kind: 'update', id: 'x', file: { title: 'Plan x, renamed', state: 'doing' } },
    ]);
  });

  it('writes it over a task the mirror creates, and adds the evidence’s own for a task the mirror left alone', () => {
    const mirror: MirrorChange[] = [{ kind: 'create', id: 'y', file: { title: 'Plan y', state: 'todo', source: { repo: REPO, plan: 'y', stage: 'ready' } } }];
    const evidence = new Map([
      ['x', proof({ openPull: true })],
      ['y', proof({ openPull: true })],
    ]);
    expect(withEvidence(mirror, [task('x')], evidence)).toEqual([
      { kind: 'create', id: 'y', file: { title: 'Plan y', state: 'doing', source: { repo: REPO, plan: 'y', stage: 'ready' } } },
      { kind: 'update', id: 'x', file: { state: 'doing' } },
    ]);
  });
});
