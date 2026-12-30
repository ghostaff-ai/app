// An agent's photo (docs/plans/ongoing/agent-photo.md): the blocks it keeps
// on its page, chosen from a fixed catalogue (blocks.ts) and drawn by the app.
// The agent writes them in its record (record/photo.ts reads the file); the
// database's `agent_photos` holds what the app draws. Pure, no I/O.

import { type Block, forOlderApps, type GoalBlock } from './blocks';
import type { WidgetSettings } from './widgets';

/** A block the file had and Ghostaff could not draw: its place in the file and why. */
export interface SkippedBlock {
  index: number;
  reason: string;
}

/**
 * A block the agent proposes for its photo, waiting for a person's «Añadir» or «Ahora no»
 * (agent-photo.md, PR 3): drawn with its real data, so the person sees what they'd get.
 * One at a time per agent.
 */
export interface PhotoProposal {
  /** What names it in the answer: its block's title (blockTitle). */
  title: string;
  /** Why the agent thinks it is worth keeping, in one sentence. */
  why: string | null;
  block: Block;
}

export interface AgentPhoto {
  agentId: string;
  blocks: Block[];
  /** The block it proposes adding, waiting for an answer; null when none. */
  proposal: PhotoProposal | null;
  /** Blocks a person put away: out of sight, restored from the same place. */
  archived: Block[];
  skipped: SkippedBlock[];
  /** When the agent says it last refreshed it (`actualizado`), else when the sync read it. */
  updatedAt: string;
  /** Why the last version of the file could not be read: the blocks are those of the last good one. */
  error: string | null;
  /** What people changed of the widgets: title, look and order (widget-look.md). */
  settings: WidgetSettings;
}

/** An agent's panel of one day (agent-photo.md, «Days»): the same blocks as its photo, for the app to move between days. */
export interface AgentPhotoDay {
  agentId: string;
  /** AAAA-MM-DD. */
  day: string;
  blocks: Block[];
  skipped: SkippedBlock[];
  updatedAt: string;
  /** Why its last version could not be read: the blocks are those of the last good one. */
  error: string | null;
}

/** The most days of an agent the app shows and the sync keeps, the newest: a year and a bit. */
export const MAX_PHOTO_DAYS = 400;

/** `bytesWithArchived`: archiving drops the oldest archived blocks past this, so what is put away never fills the agent's file. */
export const PHOTO_LIMITS = { blocks: 12, fileBytes: 40_000, declined: 30, archived: 30, bytesWithArchived: 30_000 } as const;

/**
 * A photo as the apps from before 2026-12-09 read it (`agent_photos.blocks` and `.proposal`): they draw
 * it unchecked and would crash on a kind added since, so each such block becomes a list naming it. The
 * app from then on reads `drawn_blocks` and `drawn_proposal`, whole. Goes once no supported build reads them.
 */
export function photoForOlderApps(blocks: Block[], proposal: PhotoProposal | null): { blocks: Block[]; proposal: PhotoProposal | null } {
  return { blocks: blocks.map(forOlderApps), proposal: proposal && { ...proposal, block: forOlderApps(proposal.block) } };
}

export type GoalVerdict = 'ahead' | 'on' | 'behind';

/** How far from its path a goal may be and still be «en la línea», as a share of the whole way. */
export const GOAL_TOLERANCE = 0.05;

const dayMs = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** Where the goal's straight path from `base` on `from` to `target` on `by` stands on `day`. */
export function goalPathAt(g: Pick<GoalBlock, 'base' | 'from' | 'target' | 'by'>, day: string): number {
  const start = dayMs(g.from);
  const end = dayMs(g.by);
  if (!(end > start)) return g.target;
  const t = Math.min(1, Math.max(0, (dayMs(day) - start) / (end - start)));
  return g.base + (g.target - g.base) * t;
}

/**
 * Whether a goal goes ahead of, on or behind its path, at its last point. Works for goals that go
 * down too (a target under the base): ahead is always closer to the target than the path.
 */
export function goalVerdict(g: GoalBlock): GoalVerdict | null {
  const last = g.points[g.points.length - 1];
  if (!last || g.target === g.base) return null;
  const expected = goalPathAt(g, last[0]);
  const gained = (last[1] - expected) * Math.sign(g.target - g.base);
  const tolerance = Math.abs(g.target - g.base) * GOAL_TOLERANCE;
  if (gained > tolerance) return 'ahead';
  if (gained < -tolerance) return 'behind';
  return 'on';
}

/** How a goal is moving: what it gains a day, what it needs a day from now on, and where it ends at this pace. */
export interface GoalPace {
  /** Gained a day since `from`, towards the target (negative when it moves away). */
  perDay: number;
  /** What each day left has to bring to arrive; null once the day has passed. */
  neededPerDay: number | null;
  daysLeft: number;
  /** Where it stands on `by` if it keeps this pace. */
  forecast: number;
}

/**
 * A goal's pace at its last point, as a straight line from where it started: null while there is nothing to measure
 * (no day gone by since `from`). For goals that go down too, `perDay` and `neededPerDay` are positive when it moves
 * towards the target.
 */
export function goalPace(g: GoalBlock): GoalPace | null {
  const last = g.points[g.points.length - 1];
  if (!last || g.target === g.base) return null;
  const gone = (dayMs(last[0]) - dayMs(g.from)) / 86_400_000;
  if (!(gone > 0)) return null;
  const way = Math.sign(g.target - g.base);
  const daysLeft = Math.max(0, Math.round((dayMs(g.by) - dayMs(last[0])) / 86_400_000));
  const perDay = (last[1] - g.base) / gone;
  return { perDay: perDay * way, neededPerDay: daysLeft > 0 ? ((g.target - last[1]) / daysLeft) * way : null, daysLeft, forecast: last[1] + perDay * daysLeft };
}
