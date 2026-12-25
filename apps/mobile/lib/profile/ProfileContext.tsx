import { describeError } from '@ghostaff/shared';
import type { Profile } from '@ghostaff/shared';
import { getMyProfile, saveProfile } from '@ghostaff/shared/services';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { readCache, samePerson, writeCache } from '../cache';
import { supabase } from '../supabase';

const PROFILE_KEY = 'profile';

// Who the signed-in person says they are. Null until they fill the welcome
// screen; the app asks for nothing else before it.

interface ProfileValue {
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  save: (p: Profile) => Promise<void>;
  reload: () => void;
}

const ProfileContext = createContext<ProfileValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Loading is "signed in, and not settled for this person yet", worked out at
  // render time: a flag set by the effect would leave one render, when the
  // session arrives, with a person and no profile, which sends the layout to
  // Bienvenida and loses the link that was opened (ActiveOrgContext, the same).
  const [settledFor, setSettledFor] = useState<string | null>(null);
  const loading = userId !== null && settledFor !== userId;

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setSettledFor(null);
      return;
    }
    let alive = true;
    // Who they were last time, kept on the phone, lets the app in at once (cache.ts); the read below replaces it.
    // Only a profile is kept: someone without one waits for the database before being asked for it.
    let answered = false;
    let shown = false;
    void readCache<Profile>(PROFILE_KEY).then((kept) => {
      if (!alive || answered || !kept) return;
      shown = true;
      setProfile(kept);
      setSettledFor(userId);
    });
    getMyProfile(supabase, userId)
      .then((p) => {
        answered = true;
        if (!alive) return;
        // The one on screen stays when the database says the same.
        setProfile(p && writeCache(PROFILE_KEY, p));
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

  const save = useCallback(async (p: Profile) => {
    const still = samePerson();
    const saved = await saveProfile(supabase, p);
    if (!still()) return;
    setProfile(saved);
    writeCache(PROFILE_KEY, saved);
  }, []);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  const value = useMemo(() => ({ profile, loading, error, save, reload }), [profile, loading, error, save, reload]);
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileValue {
  const v = useContext(ProfileContext);
  if (!v) throw new Error('useProfile outside ProfileProvider');
  return v;
}
