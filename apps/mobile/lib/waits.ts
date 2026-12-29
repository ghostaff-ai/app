import { type LaunchStep, type UsagePlatform, type UsageScreen, waitOf } from '@ghostaff/shared';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { isE2E } from './env';
import { count } from './usage';

// How long people wait (app-speed.md, step 3): each spinner a screen shows, timed from when it appears to when it
// goes, and how long the app takes to open. Recorded as usage data (usage-data.md), in steps rather than
// milliseconds; in development the exact time is logged too, and in the end-to-end tests' build, where
// `pnpm smooth:measure` reads «showed after» as the moment a screen had its content (.agents/smooth.config.json, `ready`).

/** When this code started running: the start of an app launch. */
let startedAt = Date.now();

/** A launch that takes longer than this sat in the background on the way: nobody waits a minute. */
const LAUNCH_MAX_MS = 60_000;

let where: { orgId: string | null; screen: UsageScreen | null } = { orgId: null, screen: null };

/**
 * Where the person is: set by the signed-in layout as it draws, before the screen below it, so a spinner that screen
 * shows knows whose and which screen it is.
 */
export function noteWhere(orgId: string | null, screen: UsageScreen | null): void {
  where = { orgId, screen };
}

/** Times a spinner: from when it appears to when it goes, or `left` when the person went to another screen first. */
export function useWaitTiming(): void {
  const since = useRef(0);
  useEffect(() => {
    since.current = Date.now();
    const at = where;
    return () => {
      if (!at.orgId || !at.screen) return;
      const ms = Date.now() - since.current;
      const wait = where.screen === at.screen ? waitOf(ms) : 'left';
      if (__DEV__ || isE2E) console.log(`[waits] ${at.screen}: ${wait === 'left' ? 'left after' : 'showed after'} ${ms} ms`);
      count(at.orgId, 'screen_waited', { screen: at.screen, wait });
    };
  }, []);
}

/** Set once this launch has been recorded, or can't be: the person had something to do on the way. */
let launchOver = false;
/** How long each step of the way in has been waited for, and since when if it still is. */
const steps = new Map<LaunchStep, { ms: number; since: number | null }>();

/** Times one step of the way in while it is `waiting`. */
export function useLaunchStep(step: LaunchStep, waiting: boolean): void {
  useEffect(() => {
    if (launchOver) return;
    const now = Date.now();
    if (!steps.has('start')) steps.set('start', { ms: now - startedAt, since: null });
    const s = steps.get(step) ?? { ms: 0, since: null };
    if (waiting) s.since ??= now;
    else if (s.since !== null) {
      s.ms += now - s.since;
      s.since = null;
    }
    steps.set(step, s);
  }, [step, waiting]);
}

/** The step that took longest of a launch of `total` ms; `other` when more of it went outside them all. */
function longestStep(total: number): { step: LaunchStep; ms: number } {
  const now = Date.now();
  const timed = [...steps].map(([step, s]) => ({ step, ms: s.ms + (s.since === null ? 0 : now - s.since) }));
  // Steps can overlap (the font and the session), so this is what surely fell outside them, or less.
  const other = total - timed.reduce((sum, s) => sum + s.ms, 0);
  return timed.reduce((most, s) => (s.ms > most.ms ? s : most), { step: 'other', ms: Math.max(0, other) });
}

/**
 * Leaves this launch out when the person had something to do on the way (signing in, a first step, a retry): how long
 * they took isn't how long the app did.
 */
export function useLaunchAside(aside: boolean): void {
  useEffect(() => {
    if (aside) launchOver = true;
  }, [aside]);
}

/**
 * Records, once per launch, how long the app took to open on the person's screens (`open`), counted from its start, and
 * which step of the way in took longest, and what it was opened on.
 */
export function useLaunchTiming(open: boolean, orgId: string | null): void {
  useEffect(() => {
    if (!open || !orgId || launchOver) return;
    launchOver = true;
    const ms = Date.now() - startedAt;
    const longest = longestStep(ms);
    if (__DEV__) console.log(`[waits] the app opened after ${ms} ms (${[...steps].map(([step, s]) => `${step} ${s.ms}`).join(', ')})`);
    if (ms > LAUNCH_MAX_MS) return;
    // The app is built for these three only.
    const platform = Platform.OS as UsagePlatform;
    count(orgId, 'app_opened', { wait: waitOf(ms), step: longest.step, step_wait: waitOf(longest.ms), platform });
  }, [open, orgId]);
}

/** Starts the count again (tests). */
export function resetWaits(): void {
  startedAt = Date.now();
  launchOver = false;
  steps.clear();
  where = { orgId: null, screen: null };
}
