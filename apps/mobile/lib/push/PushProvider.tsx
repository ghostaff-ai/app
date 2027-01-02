import type { PushData } from '@ghostaff/shared';
import { registerDevice } from '@ghostaff/shared/services';
import { router, type Href } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { cameForSomething } from '../appUpdates';
import { useAuth } from '../auth/AuthContext';
import { useActiveOrg } from '../org/ActiveOrgContext';
import { forgetLink } from '../openedLink';
import { supabase } from '../supabase';
import { deviceToken, dismissRoute, onTap, permission as readPermission, requestPermission, setForegroundFilter, type Device, type Permission } from './pushClient';
import { rememberRegisteredToken } from './registeredToken';

// Receiving pushes: registers this phone once the person is signed in and has
// allowed notifications, holds a tapped push until the (app) layout can open it
// (useOpenPushTap), and hides a reply for the chat already on screen. Asking is
// the chat's job (`ask`), never at launch (decision-notifications.md, part 2).
// The screen on view clears its own pushes from the notification centre, on
// coming on screen and each time the app comes back to the foreground on it.

interface PushValue {
  /** The phone's permission; `unsupported` on the web. */
  permission: Permission;
  /** The phone's own dialog. Registers the device when the answer is yes. */
  ask: () => Promise<Permission>;
  /** The route of the screen on view (`/chat/<agentId>`, `/decisiones`), or null on leaving it; clears its pushes. */
  setOnScreen: (route: string | null) => void;
  /** Leaving `route`: forgets it only if it is still the one on view, so a screen opened over it keeps its own. */
  leaveScreen: (route: string) => void;
}

interface PendingTap {
  tap: PushData | null;
  clear: () => void;
}

const PushContext = createContext<PushValue | null>(null);
const PendingTapContext = createContext<PendingTap | null>(null);

/** The design's default (decision-notifications.md), for a phone that names no zone or one the database doesn't know. */
export const FALLBACK_TIME_ZONE = 'Europe/Madrid';

async function register(device: Device): Promise<void> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_TIME_ZONE;
  try {
    await registerDevice(supabase, { ...device, timeZone });
  } catch (e) {
    // 22023: register_device doesn't know the phone's zone.
    if ((e as { code?: unknown } | null)?.code !== '22023' || timeZone === FALLBACK_TIME_ZONE) throw e;
    await registerDevice(supabase, { ...device, timeZone: FALLBACK_TIME_ZONE });
  }
  await rememberRegisteredToken(device.token);
}

export function PushProvider({ children }: { children: ReactNode }) {
  const { session, loading: authLoading } = useAuth();
  const userId = session?.user.id ?? null;
  const [permission, setPermission] = useState<Permission>('undetermined');
  const [tap, setTap] = useState<PushData | null>(null);
  const onScreen = useRef<string | null>(null);
  // Whose screen it is: every organisation has a General and a Decisiones, at the same route.
  const orgId = useActiveOrg().active?.id ?? null;
  const org = useRef(orgId);
  org.current = orgId;
  // Whose device and which token went to the database last, so it's written
  // once per sign-in and token, not on every render that changes the session.
  const registered = useRef<string | null>(null);

  useEffect(() => {
    setForegroundFilter((d) => d.kind === 'reply' && d.route === onScreen.current && (!d.orgId || d.orgId === org.current));
    let alive = true;
    readPermission()
      .then((p) => alive && setPermission(p))
      .catch(() => {});
    const stop = onTap((d) => {
      cameForSomething();
      setTap(d);
    });
    return () => {
      alive = false;
      stop();
    };
  }, []);

  // Nobody signed in: a held tap belongs to whoever was, never to the next account.
  useEffect(() => {
    if (!authLoading && !userId) setTap(null);
  }, [authLoading, userId, tap]);

  useEffect(() => {
    if (!userId) {
      registered.current = null;
      return;
    }
    if (permission !== 'granted') return;
    let alive = true;
    void (async () => {
      const device = await deviceToken();
      const key = device && `${userId}:${device.token}`;
      if (!alive || !device || registered.current === key) return;
      registered.current = key;
      try {
        await register(device);
      } catch {
        // The next launch tries again; until then this phone just gets no pushes.
        if (registered.current === key) registered.current = null;
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId, permission]);

  const ask = useCallback(async () => {
    const p = await requestPermission();
    setPermission(p);
    return p;
  }, []);

  const setOnScreen = useCallback((route: string | null) => {
    onScreen.current = route;
    if (route) void dismissRoute(route, org.current);
  }, []);

  const leaveScreen = useCallback((route: string) => {
    if (onScreen.current === route) onScreen.current = null;
  }, []);

  // The screen on view now shows another organisation's: its pushes go too.
  useEffect(() => {
    if (onScreen.current) void dismissRoute(onScreen.current, orgId);
  }, [orgId]);

  // Back in the app: the phone's permission may have changed in Ajustes, and pushes may have come for this screen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      readPermission()
        .then(setPermission)
        .catch(() => {});
      if (onScreen.current) void dismissRoute(onScreen.current, org.current);
    });
    return () => sub.remove();
  }, []);

  const clear = useCallback(() => setTap(null), []);
  const value = useMemo<PushValue>(() => ({ permission, ask, setOnScreen, leaveScreen }), [permission, ask, setOnScreen, leaveScreen]);
  const pending = useMemo<PendingTap>(() => ({ tap, clear }), [tap, clear]);
  return (
    <PushContext.Provider value={value}>
      <PendingTapContext.Provider value={pending}>{children}</PendingTapContext.Provider>
    </PushContext.Provider>
  );
}

export function usePush(): PushValue {
  const v = useContext(PushContext);
  if (!v) throw new Error('usePush outside PushProvider');
  return v;
}

/**
 * Opens a tapped push, the one that started the app included, once `ready`:
 * called by the (app) layout with «past every step of the way in», so its
 * Stack is mounted and none of its guards will redirect the route away. Opens
 * it in the push's organisation when that is another of the person's.
 */
export function useOpenPushTap(ready: boolean): void {
  const pending = useContext(PendingTapContext);
  if (!pending) throw new Error('useOpenPushTap outside PushProvider');
  const { tap, clear } = pending;
  const { active, organizations, choose } = useActiveOrg();
  useEffect(() => {
    if (!tap || !ready || !active) return;
    clear();
    // A link held since before they were let in gives way: this is where they asked to go last.
    forgetLink();
    if (tap.orgId && tap.orgId !== active.id && organizations.some((o) => o.id === tap.orgId)) choose(tap.orgId);
    router.push(tap.route as Href);
  }, [tap, ready, active, organizations, choose, clear]);
}
