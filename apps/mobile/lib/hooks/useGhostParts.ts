import type { GhostPart } from '@ghostaff/shared';
import { listGhostParts } from '@ghostaff/shared/services';
import { useEffect, useState } from 'react';
import { fetchShared, onForget, peekCache, readCache, useCached, watchCache } from '../cache';
import { supabase } from '../supabase';

// The parts a ghost can wear (public.ghost_parts, ghost-creator.md): the one list, read from the database so a new
// part shows without a new build. Kept like every other read (cache.ts): at once from what was read last.

const KEY = 'ghost-parts';
const fetch = () => listGhostParts(supabase);

/** The parts there are, for a screen: what was read last at once, read again on every mount. */
export function useGhostParts() {
  const { data, ...rest } = useCached<GhostPart[]>(KEY, fetch, []);
  return { parts: data, ...rest };
}

/** The parts there are if this session read them already, without waiting: undefined if not. */
export const ghostPartsKnown = (): GhostPart[] | undefined => peekCache<GhostPart[]>(KEY);

/**
 * The parts there are, for the renderer: what was read last if it has every part in `wanted`, else read now (a part
 * added since the list was kept, which only a fresh read knows).
 */
export async function ghostPartsNow(wanted: readonly string[] = []): Promise<GhostPart[]> {
  const known = peekCache<GhostPart[]>(KEY) ?? (await readCache<GhostPart[]>(KEY));
  if (known?.length && wanted.every((w) => known.some((p) => p.part === w))) return known;
  return fetchShared(KEY, fetch);
}

const NONE: GhostPart[] = [];
let readThisSession = false;
onForget(() => {
  readThisSession = false;
});

/**
 * The parts there are, for the small picture of a dressed ghost (AgentFace), which may be drawn fifty times on one
 * screen: what is known at once (this session's, else the phone's), read from the database once a session rather
 * than on every mount. Nothing known yet: none, and the ghost shows bare until the list comes.
 */
export function useGhostPartsKnown(): GhostPart[] {
  const [parts, setParts] = useState<GhostPart[] | undefined>(() => peekCache<GhostPart[]>(KEY));
  useEffect(() => {
    let live = true;
    const stop = watchCache<GhostPart[]>(KEY, (value) => {
      if (live) setParts(value);
    });
    if (!peekCache(KEY))
      void readCache<GhostPart[]>(KEY).then((kept) => {
        if (live && kept) setParts((was) => was ?? kept);
      });
    if (!readThisSession) {
      readThisSession = true;
      fetchShared(KEY, fetch).catch((e) => {
        readThisSession = false;
        console.warn('[ghost] could not read the parts there are', e);
      });
    }
    return () => {
      live = false;
      stop();
    };
  }, []);
  return parts ?? NONE;
}
