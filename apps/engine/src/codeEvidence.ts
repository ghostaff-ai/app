// The code behind a mirrored task (plan «Plan sees the work», slice 2): which plans a commit of the default branch
// is linked to, which roads to beta apply to it and when it got there, and what the linked code says about its
// task's state. A plan gone from its repo is the mirror's (codePlans.ts). Pure, no I/O.

import type { PlanSourceRoad } from '@ghostaff/shared';
import { PLAN_ID } from '@ghostaff/shared/record';
import { codePlanOf, compare, type MirrorChange, type MirroredTask } from './codePlans';

/** A commit of the branch, as the code host gives it. */
export interface CodeCommit {
  sha: string;
  parents: string[];
  message: string;
  author: string | null;
  date: string;
  files: { path: string; previous: string | null }[];
}

/** Every path a commit changed: a renamed file's old one too. */
const changedPaths = (files: CodeCommit['files']) => files.flatMap((f) => (f.previous === null ? [f.path] : [f.path, f.previous]));

/** Markdown is a plan's design or its header: never evidence of work, and nothing deploys it. */
const isCode = (path: string) => !path.endsWith('.md');

/** The code a commit changed: its paths that are not Markdown, a renamed file's old one too. What its roads go by. */
export const codePaths = (files: CodeCommit['files']): string[] => changedPaths(files).filter(isCode);

/** The plans a commit (or a pull request) is linked to by its files: those whose file it touches along with code. */
export function commitLinks(files: CodeCommit['files'], plansDir: string): { plans: string[]; code: boolean } {
  const paths = changedPaths(files);
  if (!paths.some(isCode)) return { plans: [], code: false };
  const inside = `${plansDir}/`;
  const plans = paths.flatMap((path) => {
    const plan = path.startsWith(inside) ? codePlanOf(path.slice(inside.length))?.plan : undefined;
    return plan !== undefined && PLAN_ID.test(plan) ? [plan] : [];
  });
  return { plans: [...new Set(plans)].sort(), code: true };
}

/** The largest number a pull request's column holds, Postgres's `int`: GitHub's numbers never get there. */
const MAX_PR = 2_147_483_647;

/**
 * The pull request a commit merged, by its first line: a merge commit's, or a squash's `(#N)`; null for a direct push,
 * and for what is no pull request's number (`#0`, `#01`, one past `MAX_PR`), which would not be stored.
 */
export function commitPr(message: string): number | null {
  const first = message.split('\n', 1)[0]!.trimEnd();
  const number = Number((/^Merge pull request #([1-9]\d*)\b/.exec(first) ?? /\(#([1-9]\d*)\)$/.exec(first))?.[1]);
  // NaN, of a line that names none, is not below it either.
  return number <= MAX_PR ? number : null;
}

/**
 * The roads that apply to a commit: those with a path prefix one of its code paths (`codePaths`) starts with. All of
 * them when its paths are unknown (null, its files could not be read): none can be ruled out.
 */
export function roadsFor(paths: string[] | null, roads: PlanSourceRoad[]): string[] {
  const applies = (r: PlanSourceRoad) => paths === null || r.paths.some((prefix) => paths.some((path) => path.startsWith(prefix)));
  return roads.filter(applies).map((r) => r.name);
}

/** A completed run of a road's workflow on the branch. */
export interface RoadRun {
  id: number;
  sha: string;
  /** When the run completed: GitHub's `updated_at` of a completed run. */
  at: string;
  /** What started it: `push`, `workflow_dispatch`, `pull_request`… */
  event: string;
  /** The run's jobs whose name starts with the road's `job`, each with its steps. */
  jobs: { name: string; conclusion: string | null; steps: { name: string; conclusion: string | null }[] }[];
}

/**
 * A run started by a pull request: it ran the pull request's code, never the branch's, and deploys nothing, even
 * when GitHub names the branch as its head (a pull request from `develop` to `main`).
 */
export const ofPullRequest = (run: Pick<RoadRun, 'event'>) => run.event === 'pull_request' || run.event === 'pull_request_target';

/**
 * A run proves its road when its matching jobs ran, at least one, and all succeeded. What the run says of itself is
 * not asked: a run whose one job was skipped may say it succeeded. A pull request's run proves nothing.
 *
 * With `step`, the road's step that ships, each of those jobs also has a step of that exact name that succeeded: a job
 * may succeed with that step skipped, having shipped nothing.
 */
export function proves(run: RoadRun, step?: string): boolean {
  const shipped = (job: RoadRun['jobs'][number]) =>
    job.conclusion === 'success' && (step === undefined || job.steps.some((s) => s.name === step && s.conclusion === 'success'));
  return !ofPullRequest(run) && run.jobs.length > 0 && run.jobs.every(shipped);
}

/**
 * When a road reached the commit at `seq`: the earliest completion among the runs that proved it at that commit or a
 * later one (`proofs`, each at its commit's place on the branch); null while none did. The earliest, not the last: a
 * deploy that shipped a commit shipped it then, however many deployed it again after.
 */
export function roadReachedAt(seq: number, proofs: { seq: number; at: string }[]): string | null {
  let earliest: string | null = null;
  for (const p of proofs) if (p.seq >= seq && (earliest === null || Date.parse(p.at) < Date.parse(earliest))) earliest = p.at;
  return earliest;
}

/**
 * When a commit reached beta: the latest `at` of its roads, once each was reached at it or at a later commit; null
 * until then. A commit no road applies to is in beta from `walkedAt`, when it was walked: nothing deploys it.
 */
export function inBeta(commit: { seq: number; roads: string[] }, reached: ReadonlyMap<string, { seq: number; at: string }>, walkedAt: string): string | null {
  if (!commit.roads.length) return walkedAt;
  let latest: string | null = null;
  for (const road of commit.roads) {
    const got = reached.get(road);
    if (!got || got.seq < commit.seq) return null;
    if (latest === null || Date.parse(got.at) > Date.parse(latest)) latest = got.at;
  }
  return latest;
}

/** What the linked code says of one plan; days are `YYYY-MM-DD`, as a task's `done`. */
export interface PlanEvidence {
  /** The day of its last linked commit; null without linked code. */
  lastCommitDay: string | null;
  /** The day that commit reached beta; null until then. */
  reachedDay: string | null;
  /** A linked pull request is open. */
  openPull: boolean;
}

/**
 * The task files the linked code of one repo changes, in the order of the plans' names: a todo task with a linked
 * commit or open pull request starts, and a done one with a commit of a later day is reopened. Nothing is demoted,
 * and a retired task is left to the mirror. `evidence` is by plan name.
 */
export function evidenceChanges(tasks: MirroredTask[], evidence: ReadonlyMap<string, PlanEvidence>): MirrorChange[] {
  const sorted = [...tasks].sort((a, b) => compare(a.source.plan, b.source.plan) || compare(a.id, b.id));
  return sorted.flatMap((task): MirrorChange[] => {
    const found = evidence.get(task.source.plan);
    if (!found || task.source.stage === 'retirado') return [];
    const { lastCommitDay, openPull } = found;
    if (task.state === 'todo' && (lastCommitDay !== null || openPull)) return [{ kind: 'update', id: task.id, file: { state: 'doing' } }];
    if (task.state === 'done' && task.done !== null && lastCommitDay !== null && lastCommitDay > task.done) {
      return [{ kind: 'update', id: task.id, file: { state: 'doing', done: null } }];
    }
    return [];
  });
}

/** A task as a change leaves it: a created one from its file, an updated one with the fields the change writes. */
function changed(task: MirroredTask | undefined, c: MirrorChange): MirroredTask {
  const f = c.file;
  return {
    id: c.id,
    source: f.source ?? task!.source,
    state: f.state ?? task!.state,
    title: f.title ?? task!.title,
    done: f.done !== undefined ? f.done : (task?.done ?? null),
  };
}

/**
 * The mirror's changes, then the evidence's over the tasks as the mirror left them (the ones it creates too), as one
 * change per task: the evidence's fields written over the mirror's. `tasks` are the ones `mirror` was made from.
 */
export function withEvidence(mirror: MirrorChange[], tasks: MirroredTask[], evidence: ReadonlyMap<string, PlanEvidence>): MirrorChange[] {
  const left = new Map(tasks.map((t) => [t.id, t]));
  for (const c of mirror) left.set(c.id, changed(left.get(c.id), c));
  const out = new Map(mirror.map((c) => [c.id, c]));
  for (const e of evidenceChanges([...left.values()], evidence)) {
    const c = out.get(e.id);
    out.set(e.id, c ? { ...c, file: { ...c.file, ...e.file } } : e);
  }
  return [...out.values()];
}
