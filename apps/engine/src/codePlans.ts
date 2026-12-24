// A code repo's plans as tasks of the organisation's plan (plan «Plan sees the work», slice 1): which files of its
// plans folder are plans, what each is called, and which task files of the record must be created or updated to
// mirror them. A mirrored task's identity is its `(repo, plan)`, never its id. Pure, no I/O.

import { PLAN_LIMITS, type PlanSourceStage, type PlanState, type PlanTaskSource } from '@ghostaff/shared';
import { PLAN_ID, planIdFor, type PlanTaskFileChange } from '@ghostaff/shared/record';
import type { PlanEvidence } from './codeEvidence';

/** A plan file of a code repo. */
export interface CodePlan {
  /** Its file's name without `.md`. */
  plan: string;
  stage: Exclude<PlanSourceStage, 'retirado'>;
  title: string;
  path: string;
  sha: string;
}

/** A task of the record that already mirrors a plan. */
export interface MirroredTask {
  id: string;
  source: PlanTaskSource;
  state: PlanState;
  title: string;
  /** The day it was done; null while it isn't. */
  done: string | null;
}

export type MirrorChange = { kind: 'create'; id: string; file: PlanTaskFileChange } | { kind: 'update'; id: string; file: PlanTaskFileChange };

/** What a path inside the plans folder is: a plan of `ideas/`, `ready/` or `ongoing/` (its `soak/` included), else null. */
export function codePlanOf(path: string): { plan: string; stage: CodePlan['stage'] } | null {
  const m = /^(?:(ideas|ready|ongoing)|ongoing\/soak)\/([^/]+)\.md$/.exec(path);
  if (!m) return null;
  return { plan: m[2]!, stage: (m[1] as CodePlan['stage'] | undefined) ?? 'ongoing' };
}

/** A plan's title: its first `# ` line, else its file name with its dashes made spaces; cut to a task's title. */
export function codePlanTitle(raw: string, plan: string): string {
  const heading = /^# (.*)$/m.exec(raw)?.[1]?.trim();
  const title = heading || plan.replace(/-/g, ' ');
  // The cut may leave half of a two-unit character, or a space the record's reader would trim.
  return title.slice(0, PLAN_LIMITS.taskTitle).replace(/[\uD800-\uDBFF]$/, '').trim();
}

const FURTHEST: Record<CodePlan['stage'], number> = { ideas: 0, ready: 1, ongoing: 2 };
/** A new task's state by its plan's folder; an idea makes no task. */
const STATE_IN: Partial<Record<PlanSourceStage, PlanState>> = { ready: 'todo', ongoing: 'doing' };

export const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * One plan per name: the one furthest along, and of two in one stage the one with the shortest path (`ongoing/`
 * before `ongoing/soak/`). A name that is no record id can't be a task's `fuente.plan`: it never mirrors.
 */
function byName(plans: CodePlan[]): Map<string, CodePlan> {
  const out = new Map<string, CodePlan>();
  for (const p of plans) {
    if (!PLAN_ID.test(p.plan)) continue;
    const other = out.get(p.plan);
    if (!other || (FURTHEST[p.stage] - FURTHEST[other.stage] || other.path.length - p.path.length) > 0) out.set(p.plan, p);
  }
  return out;
}

/** What an existing task's file must change to mirror its plan (`undefined`: its file is gone); null when nothing. */
function update(task: MirroredTask, found: CodePlan | undefined, evidence: PlanEvidence | undefined, today: string): PlanTaskFileChange | null {
  const stage = found?.stage ?? 'retirado';
  const moved = stage !== task.source.stage;
  // An idea is never read, so what it is called is not known: its task keeps its title.
  const renamed = found !== undefined && found.stage !== 'ideas' && found.title !== task.title;
  // Retiring a plan whose code was written was its review: the task is done the day that code reached beta. One
  // done before that code's last commit is done again, on the new day.
  const last = evidence?.lastCommitDay;
  const closes = !found && !!last && (task.state !== 'done' || (task.done !== null && last > task.done));
  if (!moved && !renamed && !closes) return null;
  // Evidence wins over the folder (the wake puts a task en marcha while its plan is still in ready/): of the folders,
  // only a move to ongoing/ changes a state, and never a done task's.
  const starts = moved && stage === 'ongoing' && task.state === 'todo';
  return {
    ...(renamed && { title: found.title }),
    ...(moved && { source: { ...task.source, stage } }),
    ...(starts && { state: 'doing' as const }),
    ...(closes && { state: 'done' as const, done: evidence.reachedDay ?? today }),
  };
}

/**
 * The task files to create or update so the record mirrors `repo`'s plans, in the order of the plans' names.
 * `plans` is every plan of the repo (one left out is taken as gone), `mirrored` the record's tasks with a source
 * (another repo's are left alone), `taken` every task id in use, `evidence` the repo's linked code by plan name.
 * Only `title`, `state`, `source`, on a new task `created`, and on one closed because its plan is gone `done` are
 * ever written.
 */
export function mirrorChanges(
  plans: CodePlan[],
  mirrored: MirroredTask[],
  taken: ReadonlySet<string>,
  today: string,
  repo: string,
  evidence: ReadonlyMap<string, PlanEvidence>,
): MirrorChange[] {
  const found = byName(plans);
  const tasks = mirrored.filter((t) => t.source.repo === repo).sort((a, b) => compare(a.source.plan, b.source.plan) || compare(a.id, b.id));
  const known = new Set(tasks.map((t) => t.source.plan));
  const names = [...new Set([...found.keys(), ...known])].sort(compare);
  const ids = new Set(taken);
  return names.flatMap((name): MirrorChange[] => {
    const p = found.get(name);
    if (known.has(name)) {
      return tasks.flatMap((t): MirrorChange[] => {
        if (t.source.plan !== name) return [];
        const file = update(t, p, evidence.get(name), today);
        return file ? [{ kind: 'update', id: t.id, file }] : [];
      });
    }
    const state = p && STATE_IN[p.stage];
    if (!p || !state) return [];
    const id = planIdFor(name, ids, 'plan');
    ids.add(id);
    return [{ kind: 'create', id, file: { title: p.title, state, source: { repo, plan: name, stage: p.stage }, created: today } }];
  });
}
