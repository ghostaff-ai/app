import {
  type Agent,
  type AgentLevel,
  boardTasks,
  milestoneProgress,
  type Plan,
  type PlanMilestone,
  planColumns,
  type PlanOwner,
  type PlanState,
  type PlanTask,
  type PlanTaskPatch,
  stripMilestones,
} from '@ghostaff/shared';
import { shortDate } from '@/lib/format';
import { monthLabel, ownerKey, ownerLook, STATE_TABS } from '@/lib/plan';

// The board you work on (docs/plans/ongoing/plan-tab-v2.md, «A — the board»): a card moved to another state or
// milestone, by dragging it on a desktop or from its «Mover» sheet anywhere; what that move writes and how it is
// undone (one more updatePlanTask with what was there before, never a special undo); the board by milestone; and
// how the person left it, kept on the device. Pure: the screens and hooks draw and send what this works out.

// A move -------------------------------------------------------------------------------------------

/** Where a card is moved to: a state, a milestone (null is «Sin hito»), or both. What is left out stays. */
export interface MoveTarget {
  state?: PlanState;
  milestone?: string | null;
}

/** What a move writes. */
export type MovePatch = Pick<PlanTaskPatch, 'state' | 'milestone' | 'done'>;

/** What changes on a task without typing, shown before the engine has written it: a move, its day, its owner. */
export type TaskChange = MovePatch & Pick<PlanTaskPatch, 'due'> & { owner?: PlanOwner | null };

/** What a move writes: only what changes; null when the card lands where it already is. */
export function movePatch(task: PlanTask, target: MoveTarget): MovePatch | null {
  const patch: MovePatch = {};
  if (target.state !== undefined && target.state !== task.state) patch.state = target.state;
  if (target.milestone !== undefined && target.milestone !== task.milestone) patch.milestone = target.milestone;
  return Object.keys(patch).length ? patch : null;
}

/** «Deshacer»: what was there before, for each thing the move changed; a task that was done, on the day it was. */
export function undoPatch(before: PlanTask, patch: MovePatch): MovePatch {
  return {
    ...(patch.state !== undefined ? { state: before.state } : {}),
    ...(patch.state !== undefined && before.state === 'done' && before.done ? { done: before.done } : {}),
    ...('milestone' in patch ? { milestone: before.milestone } : {}),
  };
}

/**
 * A task as the engine will leave it after a change: done today (or on the day the change names) when it becomes
 * done, no done day when it no longer is; a new owner who is an agent hasn't been told about it yet.
 */
export function applyMove(task: PlanTask, patch: TaskChange, today: string): PlanTask {
  const next = { ...task };
  if (patch.state !== undefined && patch.state !== task.state) {
    next.state = patch.state;
    next.done = patch.state === 'done' ? (patch.done ?? today) : null;
  }
  if (patch.milestone !== undefined) next.milestone = patch.milestone;
  if (patch.due !== undefined) next.due = patch.due;
  if (patch.owner !== undefined) {
    next.owner = patch.owner;
    if (ownerKey(patch.owner) !== ownerKey(task.owner)) next.agentToldAt = null;
  }
  return next;
}

/** The plan as read, with the moves still on their way shown already (optimistic): by task id. */
export function withMoves(plan: Plan, moves: Readonly<Record<string, MovePatch>>, today: string): Plan {
  if (!Object.keys(moves).length) return plan;
  return { ...plan, tasks: plan.tasks.map((t) => (moves[t.id] ? applyMove(t, moves[t.id]!, today) : t)) };
}

const TITLE_IN_BAR = 40;
const shortTitle = (title: string) => (title.length > TITLE_IN_BAR ? `${title.slice(0, TITLE_IN_BAR - 1).trimEnd()}…` : title);
const stateWords = (state: PlanState) => STATE_TABS.find((s) => s.state === state)!.label;

/** What the bar says after a move: «"Ficha de Google Play" movida a Hechas», «… a Por hacer y a Sin hito». */
export function moveText(task: PlanTask, patch: MovePatch, milestones: readonly PlanMilestone[]): string {
  const where: string[] = [];
  if (patch.state !== undefined) where.push(`a ${stateWords(patch.state)}`);
  if (patch.milestone !== undefined) {
    const m = patch.milestone ? milestones.find((x) => x.id === patch.milestone) : undefined;
    where.push(m ? `a «${m.title}»` : 'a Sin hito');
  }
  return `«${shortTitle(task.title)}» movida ${where.join(' y ')}`;
}

/**
 * Why this person can't move a card, or null when they can. A task an agent holds takes being able to talk to
 * that agent, as the engine checks (`mayTouch` in apps/engine/src/plan.ts), and in its words; a file naming no
 * agent of the organisation is checked by nobody.
 */
export function moveLock(task: PlanTask, agents: readonly Agent[], levels: Readonly<Record<string, AgentLevel>>): string | null {
  const owner = task.owner;
  if (owner?.kind !== 'agent' || !owner.agentId || levels[owner.agentId] === 'talk') return null;
  const name = ownerLook(owner, agents, [])?.name ?? owner.slug;
  return `«${task.title}» es de ${name}, y no puedes hablar con ese agente.`;
}

/**
 * Why a card's state can't be moved by hand, or null when it can: a task that mirrors a plan of the code takes
 * its state from the code, as the engine checks. Its milestone is still the person's; `moveLock`, which locks
 * everything, comes first.
 */
export function stateLock(task: PlanTask): string | null {
  return task.source ? 'Se mueve con el código.' : null;
}

// The header -------------------------------------------------------------------------------------

/** «4 hitos abiertos · 3 tareas en marcha». */
export function planSummary(plan: Plan): string {
  const open = stripMilestones(plan.milestones).length;
  const doing = boardTasks(plan.tasks).filter((t) => t.state === 'doing').length;
  const milestones = open === 0 ? 'Ningún hito abierto' : open === 1 ? '1 hito abierto' : `${open} hitos abiertos`;
  const tasks = doing === 0 ? 'Nada en marcha' : doing === 1 ? '1 tarea en marcha' : `${doing} tareas en marcha`;
  return `${milestones} · ${tasks}`;
}

// The board by milestone -------------------------------------------------------------------------

/** A block of «Por hito»: an open milestone, or «Sin hito» (`id` null), with its tasks in the three states. */
export interface PlanLane {
  /** What folds it, and what the device keeps: never the same for a milestone and for «Sin hito». */
  key: string;
  id: string | null;
  title: string;
  /** «Diciembre · Antes del 24 dic»; null for «Sin hito». */
  when: string | null;
  /** Dirección's line on it. */
  note: string | null;
  /** Done of all; null for «Sin hito». */
  progress: { done: number; total: number } | null;
  /** «1 de 2 hechas», or «2 tareas» for «Sin hito». */
  count: string;
  columns: Record<PlanState, PlanTask[]>;
}

export const laneKey = (id: string | null) => (id === null ? 'sin-hito' : `hito:${id}`);

const tasksWord = (n: number) => (n === 1 ? '1 tarea' : `${n} tareas`);

/**
 * «Por hito»: each open milestone in the strip's order, then «Sin hito» with the tasks that have none (or one
 * that is gone, which reads as none). A closed milestone's tasks are only on «Por estado», as its milestone
 * has left the strip.
 */
export function planLanes(plan: Plan, today: string): PlanLane[] {
  const open = stripMilestones(plan.milestones);
  const known = new Set(plan.milestones.map((m) => m.id));
  const lanes: PlanLane[] = open.map((m) => {
    const progress = milestoneProgress(plan.tasks, m.id);
    return {
      key: laneKey(m.id),
      id: m.id,
      title: m.title,
      when: m.due ? `${monthLabel(m.month, today)} · Antes del ${shortDate(m.due)}` : monthLabel(m.month, today),
      note: m.note,
      progress,
      count: `${progress.done} de ${progress.total} hechas`,
      columns: planColumns(plan.tasks, m.id),
    };
  });
  const loose = plan.tasks.filter((t) => t.milestone === null || !known.has(t.milestone));
  const columns = planColumns(loose, null);
  lanes.push({
    key: laneKey(null),
    id: null,
    title: 'Sin hito',
    when: null,
    note: null,
    progress: null,
    count: tasksWord(boardTasks(loose).length),
    columns,
  });
  return lanes;
}

// How the person left the board ------------------------------------------------------------------

export type BoardView = 'state' | 'milestone';

/** The view, and the blocks of «Por hito» folded: the person's, on this device, not in the record. */
export interface BoardPrefs {
  view: BoardView;
  folded: string[];
}

export const boardPrefsKey = (me: string, orgId: string) => `ghostaff.planBoard.${me}:${orgId}`;

/** What was kept, as far as it is understood; null when nothing readable was. */
export function parseBoardPrefs(raw: string | null): BoardPrefs | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const { view, folded } = value as { view?: unknown; folded?: unknown };
  return {
    view: view === 'milestone' ? 'milestone' : 'state',
    folded: Array.isArray(folded) ? folded.filter((k): k is string => typeof k === 'string') : [],
  };
}

// Where a dragged card lands ----------------------------------------------------------------------

/** A place a card can be dropped on, measured in the window's coordinates. */
export interface DropZoneRect {
  key: string;
  rect: { x: number; y: number; width: number; height: number };
  target: MoveTarget;
}

/** The zone under the pointer; when zones nest (a block and its columns), the innermost. */
export function zoneAt<Z extends DropZoneRect>(zones: readonly Z[], point: { x: number; y: number }): Z | null {
  let best: Z | null = null;
  for (const z of zones) {
    const { x, y, width, height } = z.rect;
    if (point.x < x || point.x > x + width || point.y < y || point.y > y + height) continue;
    if (!best || width * height < best.rect.width * best.rect.height) best = z;
  }
  return best;
}

/**
 * Where a dragged card would land: `zoneAt`, among the places that take it. With its state locked, one that
 * would change it doesn't, so under it the card finds the milestone's block, or nothing.
 */
export function landingZone<Z extends DropZoneRect>(task: PlanTask, zones: readonly Z[], point: { x: number; y: number }): Z | null {
  const takes = stateLock(task) ? zones.filter((z) => z.target.state === undefined || z.target.state === task.state) : zones;
  return zoneAt(takes, point);
}
