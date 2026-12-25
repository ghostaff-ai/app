// The organisation's plan (docs/decisions/roadmap.md): milestones that group tasks, in the app's
// words. The record keeps them as files, `plan/hitos/<id>.yaml` and `plan/tareas/<id>.yaml`
// (record/plan.ts reads and writes them); the database's `plan_milestones` and `plan_tasks` hold what
// the app shows; a person's change goes through the engine, which commits it and projects it at once.
// Pure, no I/O: the board's helpers here are shared by the app and the engine.

/** A task's three states: Por hacer · En marcha · Hechas. */
export type PlanState = 'todo' | 'doing' | 'done';

export const PLAN_STATES: readonly PlanState[] = ['todo', 'doing', 'done'];

export const isPlanState = (v: unknown): v is PlanState => PLAN_STATES.includes(v as PlanState);

/**
 * Who a task is for: an agent, by its folder's slug (`agentId` null when no agent of the organisation
 * has that slug any more), or a person, by the name the file gives (`userId` null when it is no
 * member's display name, or more than one member's).
 */
export type PlanOwner = { kind: 'agent'; agentId: string | null; slug: string } | { kind: 'person'; userId: string | null; name: string };

/** Who a person gives a task to from the app: an agent or a member, by id. */
export type PlanOwnerInput = { kind: 'agent'; agentId: string } | { kind: 'person'; userId: string };

/** Where a task or a milestone came from: a voice note or a message (by id), Trello (by card), or written in the app. */
export type PlanOriginKind = 'audio' | 'message' | 'trello' | 'app';

export const PLAN_ORIGIN_KINDS: readonly PlanOriginKind[] = ['audio', 'message', 'trello', 'app'];

export interface PlanOrigin {
  kind: PlanOriginKind;
  /** The chat message (a voice note's included) it came from. */
  messageId: string | null;
  /** Who said or wrote it, as they sign. */
  by: string | null;
  /** The day, `YYYY-MM-DD`. */
  date: string | null;
  /** The Trello card it was imported from: what keeps a second import from bringing it again. */
  card: string | null;
}

/** The folder of its repo a mirrored plan is in; `retirado` once its file is gone from there. */
export type PlanSourceStage = 'ideas' | 'ready' | 'ongoing' | 'retirado';

export const PLAN_SOURCE_STAGES: readonly PlanSourceStage[] = ['ideas', 'ready', 'ongoing', 'retirado'];

export const isPlanSourceStage = (v: unknown): v is PlanSourceStage => PLAN_SOURCE_STAGES.includes(v as PlanSourceStage);

/** The plan file a task mirrors: its repo (`owner/name`) and file name without `.md`, which are its identity. */
export interface PlanTaskSource {
  repo: string;
  plan: string;
  stage: PlanSourceStage;
}

/** A way a change reaches a source's environment: a workflow of its repo that deploys what is under `paths`. */
export interface PlanSourceRoad {
  name: string;
  /** The workflow's file name (`ci.yml`). */
  workflow: string;
  /**
   * The jobs that prove the road, by the start of their name: a run proves it only when such jobs ran and all
   * succeeded or, with a `step`, when that step of each succeeded. Never the run as a whole, which may say it
   * succeeded when its one job was skipped.
   */
  job: string;
  /**
   * The step of each matching job that ships the change; without it, the job's success. For a job that can
   * end green having skipped what ships.
   */
  step?: string;
  /** Path prefixes (`apps/engine/`), not globs. */
  paths: string[];
}

/** A source's roads as stored: the valid ones, and why each other was refused, in Spanish. */
export function planSourceRoads(raw: unknown): { roads: PlanSourceRoad[]; refused: string[] } {
  const roads: PlanSourceRoad[] = [];
  const refused: string[] = [];
  if (!Array.isArray(raw)) return { roads, refused: ['Los caminos deben ser una lista.'] };
  const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
  raw.forEach((entry: unknown, i) => {
    const { name, workflow, job, step, paths } = (entry ?? {}) as Record<string, unknown>;
    if (!text(name)) return refused.push(`El camino ${i + 1} no tiene nombre.`);
    const road = `El camino «${name}»`;
    // The engine keeps each road's last run by its name.
    if (roads.some((r) => r.name === name)) return refused.push(`${road} está repetido.`);
    if (typeof workflow !== 'string' || !/^[^/\\]+\.ya?ml$/.test(workflow)) return refused.push(`${road}: \`workflow\` debe ser el nombre de un archivo .yml o .yaml.`);
    // Only a job that ran proves a road: a run whose one job was skipped may still say it succeeded.
    if (job === undefined || job === null) return refused.push(`${road} no tiene \`job\`: el job que despliega.`);
    if (!text(job)) return refused.push(`${road}: \`job\` debe ser el nombre de un job.`);
    // Only an absent step leaves the job's success as the proof: a blank or null one is a mistake, not that.
    if (step !== undefined && !text(step)) return refused.push(`${road}: \`step\` debe ser el nombre de un paso.`);
    if (!Array.isArray(paths) || paths.length === 0 || !paths.every(text)) return refused.push(`${road} no tiene rutas en \`paths\`.`);
    const outside = paths.find((p) => p.startsWith('/') || p.includes('..'));
    if (outside !== undefined) return refused.push(`${road}: la ruta «${outside}» no puede empezar por «/» ni llevar «..».`);
    roads.push({ name, workflow, job, ...(step !== undefined && { step }), paths });
  });
  return { roads, refused };
}

/** A commit of the branch linked to a task's plan. */
export interface CodeCommitEvidence {
  sha: string;
  /** Its first line. */
  message: string;
  /** The pull request it merged; null for a direct push. */
  pr: number | null;
  committedAt: string;
  /** When it reached the environment; null until then. */
  reachedAt: string | null;
}

/** A pull request linked to a task's plan. */
export interface CodePullEvidence {
  number: number;
  title: string;
  open: boolean;
}

/** The code behind a mirrored task. */
export interface CodeEvidence {
  /** Newest first, 50 at most. */
  commits: CodeCommitEvidence[];
  /** Open ones first, 50 at most. */
  pulls: CodePullEvidence[];
  /** The branch read; null before the source's first read. */
  branch: string | null;
  /** The environment a change arrives at (`beta`). */
  doneEnv: string;
}

/** What proposals share: tasks and milestones an agent or an import proposes, until a person accepts them. */
export interface PlanProposalFields {
  /** Proposed, not accepted yet: it shows only in «Revisar». */
  proposal: boolean;
  /** Who proposed it («Dirección», or the person who imported from Trello). */
  proposedBy: string | null;
  /** Why the proposal comes unticked («Lo dijo con un "igual"»). */
  doubt: string | null;
  origin: PlanOrigin | null;
}

export interface PlanMilestone extends PlanProposalFields {
  /** Its file's name: stable, what a task's `milestone` and every route name. */
  id: string;
  title: string;
  /** The month it belongs to, `YYYY-MM`. */
  month: string;
  /** The day it should be done by, `YYYY-MM-DD`. */
  due: string | null;
  explanation: string | null;
  /** Closed milestones leave the strip. */
  closed: boolean;
  /** Dirección's line on whether it gets there; only the main agent writes it. */
  note: string | null;
  updatedAt: string;
}

export interface PlanTask extends PlanProposalFields {
  /** Its file's name: stable, what every route names. */
  id: string;
  title: string;
  state: PlanState;
  owner: PlanOwner | null;
  /** The id of the milestone it belongs to; one that no longer exists reads as none. */
  milestone: string | null;
  /** `YYYY-MM-DD`. */
  due: string | null;
  notes: string | null;
  /** The day it was written, `YYYY-MM-DD`. */
  created: string | null;
  /** The day it was done, `YYYY-MM-DD`. */
  done: string | null;
  /** When its agent was told about it (the wake, roadmap.md PR 3); null again when its agent changes. */
  agentToldAt: string | null;
  /** The plan it mirrors; null for a task of the plan's own. */
  source: PlanTaskSource | null;
  /**
   * Where a mirrored task's linked code is (`code_phase`): the branch read while some of it has not reached the
   * environment, the environment's name once all of it has; null without linked code.
   */
  phase: string | null;
  updatedAt: string;
}

export interface Plan {
  milestones: PlanMilestone[];
  tasks: PlanTask[];
}

/** A new task, written by a person in the app. */
export interface NewPlanTask {
  title: string;
  /** `todo` when not given. */
  state?: PlanState;
  owner?: PlanOwnerInput | null;
  milestone?: string | null;
  due?: string | null;
  notes?: string | null;
}

/** A change to a task: what is given changes, null takes it away, what is left out stays. */
export interface PlanTaskPatch {
  title?: string;
  state?: PlanState;
  owner?: PlanOwnerInput | null;
  milestone?: string | null;
  due?: string | null;
  notes?: string | null;
  /**
   * With `state: 'done'` only: the day it was done, not today. «Deshacer» sends it, so a task taken out of
   * Hechas and put back keeps the day it had. Never a day still to come.
   */
  done?: string;
}

/** A proposal a person accepts, with the owner, milestone and date they changed first. */
export interface PlanProposalAccept {
  id: string;
  owner?: PlanOwnerInput | null;
  milestone?: string | null;
  due?: string | null;
}

/** «Guardar N» in «Revisar»: the tasks and milestones accepted and those discarded, in one change. */
export interface PlanProposalAnswer {
  accept?: PlanProposalAccept[];
  discard?: string[];
  acceptMilestones?: string[];
  discardMilestones?: string[];
}

export interface NewPlanMilestone {
  title: string;
  month: string;
  due?: string | null;
  explanation?: string | null;
}

/** A change to a milestone; `closed: true` closes it, `false` opens it again. */
export interface PlanMilestonePatch {
  title?: string;
  month?: string;
  due?: string | null;
  explanation?: string | null;
  closed?: boolean;
}

/** What a Trello import did: proposals written, and cards already in the plan from an earlier import. */
export interface TrelloImportResult {
  proposed: number;
  already: number;
}

/** The plan's limits, as the files, the database and the engine hold them. */
export const PLAN_LIMITS = {
  milestoneTitle: 120,
  taskTitle: 200,
  explanation: 600,
  note: 300,
  notes: 2000,
  doubt: 300,
  /** A name as it signs: `propone`, `por`, `persona`. */
  name: 120,
  fileBytes: 20_000,
  /** The most proposals an agent writes in one call, and accepted or discarded in one «Guardar». */
  batch: 50,
  /** The most cards one Trello import brings. */
  trelloCards: 300,
  /** A Trello export as the engine takes it. */
  trelloBytes: 15 * 1024 * 1024,
} as const;

/** A day, `YYYY-MM-DD`, that exists in the calendar. */
export function isPlanDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** A month, `YYYY-MM`. */
export const isPlanMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** The tasks that are on the board: accepted, not proposals. */
export const boardTasks = (tasks: readonly PlanTask[]) => tasks.filter((t) => !t.proposal);

/** What waits in «Revisar»: the proposed tasks and milestones. */
export function planProposals(plan: Plan): { tasks: PlanTask[]; milestones: PlanMilestone[] } {
  return { tasks: plan.tasks.filter((t) => t.proposal), milestones: plan.milestones.filter((m) => m.proposal) };
}

/** A milestone's progress: its accepted tasks done, of all its accepted tasks. */
export function milestoneProgress(tasks: readonly PlanTask[], milestoneId: string): { done: number; total: number } {
  const mine = boardTasks(tasks).filter((t) => t.milestone === milestoneId);
  return { done: mine.filter((t) => t.state === 'done').length, total: mine.length };
}

/** The accepted tasks under the strip's filter: every one with `null` («Todo»), else the milestone's. */
export const tasksOfMilestone = (tasks: readonly PlanTask[], milestoneId: string | null) =>
  boardTasks(tasks).filter((t) => milestoneId === null || t.milestone === milestoneId);

const byDueThenTitle = (a: PlanTask, b: PlanTask) =>
  (a.due ?? '9999').localeCompare(b.due ?? '9999') || (a.created ?? '').localeCompare(b.created ?? '') || a.title.localeCompare(b.title, 'es');

/**
 * The board's three columns under the filter: what is to do and in progress by due date (none last),
 * what is done the latest first.
 */
export function planColumns(tasks: readonly PlanTask[], milestoneId: string | null): Record<PlanState, PlanTask[]> {
  const shown = tasksOfMilestone(tasks, milestoneId);
  return {
    todo: shown.filter((t) => t.state === 'todo').sort(byDueThenTitle),
    doing: shown.filter((t) => t.state === 'doing').sort(byDueThenTitle),
    done: shown.filter((t) => t.state === 'done').sort((a, b) => (b.done ?? '').localeCompare(a.done ?? '') || a.title.localeCompare(b.title, 'es')),
  };
}

/** How many accepted tasks there are in each state under the filter. */
export function planCounts(tasks: readonly PlanTask[], milestoneId: string | null): Record<PlanState, number> {
  const out: Record<PlanState, number> = { todo: 0, doing: 0, done: 0 };
  for (const t of tasksOfMilestone(tasks, milestoneId)) out[t.state]++;
  return out;
}

/** The strip's milestones: open and accepted, by month, then due date, then title. A past month's still open shows first. */
export function stripMilestones(milestones: readonly PlanMilestone[]): PlanMilestone[] {
  return milestones
    .filter((m) => !m.closed && !m.proposal)
    .sort((a, b) => a.month.localeCompare(b.month) || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title, 'es'));
}

/** `count` months from the one `today` (`YYYY-MM-DD`) falls in: the strip's «this one and the next five». */
export function planMonths(today: string, count = 6): string[] {
  if (!isPlanDay(today)) throw new Error(`not a day: ${today}`);
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}
