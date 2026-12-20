import type { GhostPart } from '@ghostaff/shared';
import { listGhostParts } from '@ghostaff/shared/services';
import { fetchShared, peekCache, readCache, useCached } from '../cache';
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

/** The parts there are, for the renderer: what was read last if anything was, else read now. */
export async function ghostPartsNow(): Promise<GhostPart[]> {
  const known = peekCache<GhostPart[]>(KEY) ?? (await readCache<GhostPart[]>(KEY));
  return known?.length ? known : fetchShared(KEY, fetch);
}
