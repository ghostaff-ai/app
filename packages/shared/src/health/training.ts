// What a day's blocks say of its training, and our own estimates of effort and recovery
// (docs/plans/ongoing/wearables.md). Ours, from published methods, and always said to be estimates: they are not
// Whoop's Strain and Recovery, whose formulas are private, and nothing here comes from Whoop's data or patents.

import { mean, minuteOfDay, type PulseBlock, realPulse, sd } from './pulse';

export const BLOCK_MINUTES = 5;

/** Steps in 5 minutes from which a block is walking (80 a minute) or running (130 a minute). */
const WALK_STEPS = 400;
const RUN_STEPS = 650;
/** A pulse from which a block without those steps is exercise all the same (a bike, weights, a match). */
const HIGH_PULSE = 120;

export type ActivityKind = 'running' | 'walking' | 'other';

/** The fewest active blocks that make a session: 10 minutes running, 15 with a high pulse, 20 walking. */
const MIN_BLOCKS: Record<ActivityKind, number> = { running: 2, other: 3, walking: 4 };

export interface TrainingBlock extends PulseBlock {
  distance: number | null;
}

export interface SessionStats {
  steps: number;
  distance_m: number;
  avg_hr_bpm: number | null;
  max_hr_bpm: number | null;
}

export interface Activity extends SessionStats {
  kind: ActivityKind;
  /** Local, HH:MM; `end` is the end of its last block, up to 24:00. */
  start: string;
  end: string;
  minutes: number;
}

const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

function kindOf(b: TrainingBlock): ActivityKind | null {
  if ((b.steps ?? 0) >= RUN_STEPS) return 'running';
  if ((b.hr ?? 0) >= HIGH_PULSE) return 'other';
  if ((b.steps ?? 0) >= WALK_STEPS) return 'walking';
  return null;
}

/** What the blocks between two local minutes add up to. Pulse is the blocks' own: a short peak doesn't show. */
export function sessionStats(blocks: readonly TrainingBlock[], fromMinute: number, toMinute: number): SessionStats {
  const inside = realPulse(blocks).filter((b) => minuteOfDay(b.time) >= fromMinute && minuteOfDay(b.time) < toMinute);
  const hrs = inside.map((b) => b.hr).filter((h): h is number => !!h);
  return {
    steps: inside.reduce((sum, b) => sum + (b.steps ?? 0), 0),
    distance_m: Math.round(inside.reduce((sum, b) => sum + (b.distance ?? 0), 0)),
    avg_hr_bpm: hrs.length ? Math.round(mean(hrs)) : null,
    max_hr_bpm: hrs.length ? Math.max(...hrs) : null,
  };
}

/** The sessions a day's blocks show, one quiet block inside allowed. A session is what most of its blocks are. */
export function detectActivities(blocks: readonly TrainingBlock[]): Activity[] {
  const active = realPulse(blocks)
    .map((b) => ({ minute: minuteOfDay(b.time), kind: kindOf(b) }))
    .filter((b): b is { minute: number; kind: ActivityKind } => b.kind !== null);
  const groups: (typeof active)[] = [];
  for (const b of active) {
    const last = groups.at(-1);
    if (last && b.minute - last.at(-1)!.minute <= 2 * BLOCK_MINUTES) last.push(b);
    else groups.push([b]);
  }
  return groups.flatMap((g) => {
    const count = (k: ActivityKind) => g.filter((b) => b.kind === k).length;
    const kind = (['running', 'other', 'walking'] as const).reduce((a, b) => (count(b) > count(a) ? b : a));
    if (g.length < MIN_BLOCKS[kind]) return [];
    const from = g[0]!.minute;
    const to = g.at(-1)!.minute + BLOCK_MINUTES;
    return [{ kind, start: hhmm(from), end: hhmm(to), minutes: to - from, ...sessionStats(blocks, from, to) }];
  });
}

export type Sex = 'male' | 'female';

/** Banister's training impulse, whose weighting differs by sex (Banister 1991). */
const BANISTER: Record<Sex, { a: number; b: number }> = { male: { a: 0.64, b: 1.92 }, female: { a: 0.86, b: 1.67 } };
/** Below this share of the heart-rate reserve a block is daily life, not effort (our choice). */
const EFFORT_FLOOR = 0.3;
/** How fast the 0–21 scale fills: an impulse of 100, about an hour of hard running, gives 13 (our choice). */
const EFFORT_SCALE = 100;
export const EFFORT_MAX = 21;

/** A day's effort from 0 to 21: Banister's impulse over its blocks with a real pulse, on a curve that flattens. */
export function effort(blocks: readonly PulseBlock[], who: { restingHr: number; maxHr: number; sex: Sex }): number {
  const { a, b } = BANISTER[who.sex];
  const impulse = realPulse(blocks).reduce((sum, block) => {
    if (!block.hr) return sum;
    const share = Math.min(1, (block.hr - who.restingHr) / (who.maxHr - who.restingHr));
    return share < EFFORT_FLOOR ? sum : sum + BLOCK_MINUTES * share * a * Math.exp(b * share);
  }, 0);
  return Math.round(EFFORT_MAX * (1 - Math.exp(-impulse / EFFORT_SCALE)) * 10) / 10;
}

/** Nights before a person's own normal is known. */
export const RECOVERY_MIN_NIGHTS = 14;
/** Nights that normal is taken over. */
export const RECOVERY_WINDOW = 30;

export interface Night {
  restingHr: number;
  sleepMinutes: number;
}

/** The share of a normal curve below z (Abramowitz and Stegun 26.2.17). */
function below(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail =
    (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) *
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

/**
 * Recovery from 0 to 100, 50 a usual night: how much lower the resting pulse and longer the sleep are than in the
 * nights before (`before`, any order, the last RECOVERY_WINDOW). Our weights, 60 % pulse and 40 % sleep. Null until
 * there are RECOVERY_MIN_NIGHTS. No HRV: the band's needs its maker's licence.
 */
export function recovery(tonight: Night, before: readonly Night[]): number | null {
  if (before.length < RECOVERY_MIN_NIGHTS) return null;
  // A floor on each spread, so very even nights don't turn 1 bpm or 5 minutes into an extreme.
  const z = (value: number, all: number[], floor: number) => (value - mean(all)) / Math.max(sd(all), floor);
  const pulse = z(tonight.restingHr, before.map((n) => n.restingHr), 2);
  const sleep = z(tonight.sleepMinutes, before.map((n) => n.sleepMinutes), 30);
  return Math.round(100 * below((-0.6 * pulse + 0.4 * sleep) / Math.hypot(0.6, 0.4)));
}
