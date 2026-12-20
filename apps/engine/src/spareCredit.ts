// Extra runs from a subscription's spare weekly use (docs/plans/ongoing/ordago-agents-in-ghostaff.md,
// «Spare credit», Álvaro 2026-12-07: «divide the credits into 7 days and see if we are below that spent
// concerning the day we are»).
//
// A Claude subscription's week is a budget spent evenly: by any instant, the share of the week gone by is
// what it could have used. When it has used less than that by a margin, what it did not use would be lost at
// the reset, so an agent an owner opted in (agents.fills_spare) gets a run beyond its timetable. The margin
// keeps a reserve for people's chats; the 5-hour window and a ceiling on the week keep extra runs from
// pushing the subscription to a limit people would then meet.

import { type ApiCredit, creditPace, type Limits } from '@ghostaff/shared';
import type { RunnerAgent } from './runner';

const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * 24 * HOUR_MS;

export const SPARE = {
  /** How far behind the week's pace the subscription must be: 10 points of the week, kept for people. */
  margin: 0.1,
  /** No extra run while the 5-hour window is at or past half. */
  maxFiveHour: 0.5,
  /** No extra run once the week is this used, however late in it. */
  maxWeek: 0.85,
  /** A reading older than this says too little about now: the week is taken as used at its even pace since. */
  maxReadingAgeMs: 6 * HOUR_MS,
  /** With no reading since the week reset, the share of the week to let go by before an extra run goes to find out. */
  unreadWeek: 0.2,
  /** This many finished extra runs in a row that changed nothing stop the agent's until the next Madrid week. */
  maxFruitless: 3,
  /** At most this many extra runs of one agent a Madrid day, whatever the credit says (8 until Álvaro, 2026-12-09). */
  maxPerDay: 20,
  /** No extra run this close to the agent's next timetable fire, which it would make skip as busy. */
  quietBeforeFireMs: 30 * 60_000,
} as const;

/** Why the subscription has no spare use for an extra run now. */
export type NoSpare = 'no_reading' | 'new_week' | 'at_limit' | 'five_hour' | 'week_high' | 'on_pace';

export type SpareVerdict = { spare: true; used: number; budget: number } | { spare: false; why: NoSpare; used?: number; budget?: number };

/**
 * Whether a subscription's last reading leaves spare weekly use now: the share of the week gone by
 * (from its reset time, 7 days long) less what it used, at least SPARE.margin. No reading, or an unknown
 * use or reset, is not taken as spare. We only learn a subscription's use when a run or reply uses it, so one
 * nobody uses has an old reading just when it has the most to lose: past SPARE.maxReadingAgeMs the week is taken
 * as used at its even pace since, and one that reset since its reading is worth an extra run to find out once
 * SPARE.unreadWeek of it has gone by. That run brings a fresh reading.
 */
export function spareOf(limits: Limits | null | undefined, now: Date): SpareVerdict {
  const week = limits?.sevenDay;
  const resetsAt = week?.resetsAt ? Date.parse(week.resetsAt) : NaN;
  if (!week || week.utilization === null || !Number.isFinite(resetsAt)) return { spare: false, why: 'no_reading' };
  const readAt = limits?.readAt ? Date.parse(limits.readAt) : NaN;
  if (!Number.isFinite(readAt)) return { spare: false, why: 'no_reading' };
  if (resetsAt <= now.getTime()) {
    const gone = ((now.getTime() - resetsAt) % WEEK_MS) / WEEK_MS;
    return gone >= SPARE.unreadWeek ? { spare: true, used: 0, budget: gone } : { spare: false, why: 'new_week', used: 0, budget: gone };
  }
  const five = limits?.fiveHour;
  const fiveLive = five?.resetsAt ? Date.parse(five.resetsAt) > now.getTime() : true;
  if ([week, fiveLive ? five : undefined].some((w) => w?.status === 'rejected')) return { spare: false, why: 'at_limit' };
  if (fiveLive && (five?.utilization ?? 0) >= SPARE.maxFiveHour) return { spare: false, why: 'five_hour' };
  const age = now.getTime() - readAt;
  const used = week.utilization + (age > SPARE.maxReadingAgeMs ? age / WEEK_MS : 0);
  const budget = Math.min(1, Math.max(0, 1 - (resetsAt - now.getTime()) / WEEK_MS));
  if (used >= SPARE.maxWeek) return { spare: false, why: 'week_high', used, budget };
  if (budget - used < SPARE.margin) return { spare: false, why: 'on_pace', used, budget };
  return { spare: true, used, budget };
}

/**
 * Whether a key's monthly credit (own-harness.md, «The Claude Team plan's API credit») leaves spare use now: the
 * share of its month gone by less what it spent, at least SPARE.margin, as a subscription's week. What it spent is
 * our own count (chatStore.ts aiAccounts), so it is never stale; it misses what others spend of a shared credit,
 * which Anthropic then refuses, and the run moves on to a subscription. No ceiling but the credit itself: what is
 * left at the renewal is lost, and the margin keeps the last of it for people's chats.
 */
export function creditSpareOf(credit: ApiCredit, now: Date): SpareVerdict {
  const { used, budget } = creditPace(credit, now);
  if (used >= 1) return { spare: false, why: 'at_limit', used, budget };
  if (budget - used < SPARE.margin) return { spare: false, why: 'on_pace', used, budget };
  return { spare: true, used, budget };
}

/** The database as extra runs need it (service role; jobsStore.ts supabaseSpareStore). */
export interface SpareStore {
  /** Every agent on our runner an owner opted in. */
  fillingAgents(): Promise<RunnerAgent[]>;
  /** How many extra runs of the agent started on our runner since `since`. */
  fillRunsSince(agentId: string, since: Date): Promise<number>;
  /** How the agent's latest finished timetable or extra run since `since` ended; null when none did. */
  lastOwnRun(agentId: string, since: Date): Promise<{ state: 'done' | 'failed'; noteworthy: boolean; pushedWork: boolean } | null>;
  /** Whether each of the agent's latest finished extra runs since `since` changed anything, newest first, at most `limit`. */
  fillsChanged(agentId: string, since: Date, limit: number): Promise<boolean[]>;
  /** An AI account's latest limits; null when the account is gone. */
  connectionLimits(connectionId: string): Promise<Limits | null>;
}
