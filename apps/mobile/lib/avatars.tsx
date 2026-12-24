import { memberAvatars } from '@ghostaff/shared/services';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { readsSettled, useCached } from './cache';
import { useSignedLink } from './links';
import { supabase } from './supabase';

// Profile photos (Jaime, 2026-11-26): the photos of the active organisation's
// members, by person, for every face the app draws (a message's avatar,
// Personas). Their links are kept with every other picture's (links.ts).

interface Avatars {
  pathOf: (userId: string | null | undefined) => string | null;
  reload: () => void;
}

const NONE: Record<string, string> = {};

const AvatarsContext = createContext<Avatars>({ pathOf: () => null, reload: () => {} });

export function AvatarsProvider({ orgId, children }: { orgId: string | null; children: ReactNode }) {
  const key = orgId ? `avatars:${orgId}` : null;
  const read = useMemo(() => (orgId ? () => memberAvatars(supabase, orgId) : null), [orgId]);
  const { data: paths, reload: readAgain } = useCached(key, read, NONE);
  // After a photo changed: a read already on its way may answer with the photo from before.
  const reload = useCallback(() => void (key ? readsSettled(key) : Promise.resolve()).then(readAgain), [key, readAgain]);
  const value = useMemo<Avatars>(() => ({ pathOf: (id) => (id ? paths[id] ?? null : null), reload }), [paths, reload]);
  return <AvatarsContext.Provider value={value}>{children}</AvatarsContext.Provider>;
}

export const useAvatars = () => useContext(AvatarsContext);

/**
 * A photo's link, once known; null while it loads, when there is none or when it didn't open, so the face shows what
 * it shows without a photo. `failed` goes to the picture's onError: a link that ran out is asked again.
 */
export function usePhoto(path: string | null | undefined): { url: string | null; failed: () => void } {
  const link = useSignedLink('avatars', path);
  const [broken, setBroken] = useState<string | null>(null);
  const failed = () => {
    setBroken(link.url);
    link.failed();
  };
  return { url: link.url === broken ? null : link.url, failed };
}
