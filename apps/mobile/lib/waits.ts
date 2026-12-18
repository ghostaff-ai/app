import { type UsageScreen, waitOf } from '@ghostaff/shared';
import { useEffect, useRef } from 'react';
import { count } from './usage';

// How long people wait (app-speed.md, step 3): each spinner a screen shows, timed from when it appears to when it
// goes, and how long the app takes to open. Recorded as usage data (usage-data.md), in steps rather than
// milliseconds; in development the exact time is logged too.

/** When this code started running: the start of an app launch. */
const startedAt = Date.now();

/** A launch that takes longer than this had the person doing something on the way (signing in, a first step). */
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
      if (__DEV__) console.log(`[waits] ${at.screen}: ${wait === 'left' ? 'left after' : 'showed after'} ${ms} ms`);
      count(at.orgId, 'screen_waited', { screen: at.screen, wait });
    };
  }, []);
}

let launchCounted = false;

/** Records, once per launch, how long the app took to open on the person's screens (`open`), counted from its start. */
export function useLaunchTiming(open: boolean, orgId: string | null): void {
  useEffect(() => {
    if (!open || !orgId || launchCounted) return;
    launchCounted = true;
    const ms = Date.now() - startedAt;
    if (__DEV__) console.log(`[waits] the app opened after ${ms} ms`);
    if (ms <= LAUNCH_MAX_MS) count(orgId, 'app_opened', { wait: waitOf(ms) });
  }, [open, orgId]);
}

/** Starts the count again (tests). */
export function resetWaits(): void {
  launchCounted = false;
  where = { orgId: null, screen: null };
}
