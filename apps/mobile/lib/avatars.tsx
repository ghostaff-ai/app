import { memberAvatars } from '@ghostaff/shared/services';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSignedLink } from './links';
import { supabase } from './supabase';

// Profile photos (Jaime, 2026-11-26): the photos of the active organisation's
// members, by person, for every face the app draws (a message's avatar,
// Personas). Their links are kept with every other picture's (links.ts).

interface Avatars {
  pathOf: (userId: string | null | undefined) => string | null;
  reload: () => void;
}

const AvatarsContext = createContext<Avatars>({ pathOf: () => null, reload: () => {} });

export function AvatarsProvider({ orgId, children }: { orgId: string | null; children: ReactNode }) {
  const [paths, setPaths] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!orgId) return;
    let alive = true;
    void memberAvatars(supabase, orgId)
      .then((p) => alive && setPaths(p))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [orgId, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const value = useMemo<Avatars>(() => ({ pathOf: (id) => (id ? paths[id] ?? null : null), reload }), [paths, reload]);
  return <AvatarsContext.Provider value={value}>{children}</AvatarsContext.Provider>;
}

export const useAvatars = () => useContext(AvatarsContext);

/** A photo's link, once known; null while it loads or when there is none. */
export const usePhotoUrl = (path: string | null | undefined): string | null => useSignedLink('avatars', path).url;
