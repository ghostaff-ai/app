import { describeError } from '@ghostaff/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MyOrganization } from '@ghostaff/shared';
import { listMyOrganizations } from '@ghostaff/shared/services';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { readCache, samePerson, writeCache } from '../cache';
import { supabase } from '../supabase';

// Which organisation the person is looking at. Remembered on the device, so
// the app reopens where they left it; falls back to the first one they belong to.

const STORAGE_KEY = 'ghostaff.activeOrgId';
const ORGS_KEY = 'organizations';

interface ActiveOrgValue {
  organizations: MyOrganization[];
  active: MyOrganization | null;
  loading: boolean;
  error: string | null;
  choose: (orgId: string) => void;
  /** After creating or joining one: reload the list and open it. With none, the list as it is now and whichever comes first. */
  enter: (orgId?: string) => Promise<void>;
  reload: () => void;
}

const ActiveOrgContext = createContext<ActiveOrgValue | null>(null);

export function ActiveOrgProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [organizations, setOrganizations] = useState<MyOrganization[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Whose list is on screen: loading is "signed in, and not settled for this
  // person yet", worked out at render time. A flag set by the effect would be
  // a render late: when the session arrives there is one render with a person
  // and no organisation yet, which flips the layout's guards to Empezar and
  // loses the link that was opened. A reload (after creating or joining an
  // organisation) keeps the old list on screen meanwhile: the layout swaps its
  // navigator for a spinner while loading, and swapping it out mid-navigation
  // loses the navigation (SDK 58 reports it as an error).
  const [settledFor, setSettledFor] = useState<string | null>(null);
  const loading = userId !== null && settledFor !== userId;

  // One person's choice never carries over to the next.
  useEffect(() => () => setActiveId(null), [userId]);

  useEffect(() => {
    if (!userId) {
      setOrganizations([]);
      setSettledFor(null);
      return;
    }
    let alive = true;
    const stored = AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
    const open = (orgs: MyOrganization[], id: string | null) => {
      setOrganizations(orgs);
      // The one on screen stays while they still belong to it: it may have been chosen (a tapped push) after `id`
      // was read from the phone.
      const has = (orgId: string | null) => orgs.some((o) => o.id === orgId);
      setActiveId((now) => (has(now) ? now : has(id) ? id : (orgs[0]?.id ?? null)));
    };
    // The organisations kept on the phone from last time let the app in at once (cache.ts); the read below
    // replaces them. Only a list with one in it is kept: someone with none waits for the database.
    let answered = false;
    let shown = false;
    void Promise.all([readCache<MyOrganization[]>(ORGS_KEY), stored]).then(([kept, id]) => {
      if (!alive || answered || !kept?.length) return;
      shown = true;
      open(kept, id);
      setSettledFor(userId);
    });
    Promise.all([listMyOrganizations(supabase, userId), stored])
      .then(([orgs, id]) => {
        answered = true;
        if (!alive) return;
        // Those on screen stay when the database says the same.
        open(writeCache(ORGS_KEY, orgs), id);
        setError(null);
      })
      // With what was kept on screen, a failed refresh leaves it there: the screens below say when they can't read.
      .catch((e: unknown) => {
        answered = true;
        if (alive && !shown) setError(describeError(e).text);
      })
      .finally(() => alive && setSettledFor(userId));
    return () => {
      alive = false;
    };
  }, [userId, tick]);

  const choose = useCallback((orgId: string) => {
    setActiveId(orgId);
    AsyncStorage.setItem(STORAGE_KEY, orgId).catch(() => {});
  }, []);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  // Loads the new list before switching, so `active` is never briefly missing
  // (which would flip the layout's guards and send the person to Empezar).
  const enter = useCallback(
    async (orgId?: string) => {
      if (!userId) return;
      const still = samePerson();
      const orgs = await listMyOrganizations(supabase, userId);
      if (!still()) return;
      if (orgId) await AsyncStorage.setItem(STORAGE_KEY, orgId).catch(() => {});
      if (!still()) return;
      setOrganizations(orgs);
      setActiveId(orgs.find((o) => o.id === orgId)?.id ?? orgs[0]?.id ?? null);
      writeCache(ORGS_KEY, orgs);
    },
    [userId],
  );

  const value = useMemo<ActiveOrgValue>(
    () => ({
      organizations,
      active: organizations.find((o) => o.id === activeId) ?? null,
      loading,
      error,
      choose,
      enter,
      reload,
    }),
    [organizations, activeId, loading, error, choose, enter, reload],
  );

  return <ActiveOrgContext.Provider value={value}>{children}</ActiveOrgContext.Provider>;
}

export function useActiveOrg(): ActiveOrgValue {
  const v = useContext(ActiveOrgContext);
  if (!v) throw new Error('useActiveOrg outside ActiveOrgProvider');
  return v;
}
