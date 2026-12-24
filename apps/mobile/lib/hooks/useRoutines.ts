import type { Routine } from '@ghostaff/shared';
import { listRoutines } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { readsSettled, useCached } from '../cache';
import { supabase } from '../supabase';

const READ_FAILED = 'No hemos podido leer las tareas programadas. Vuelve a intentarlo en un momento.';

/**
 * The routines the signed-in person sees with one agent (agent-routines.md):
 * their own and the team's, shown at once from what was read last (cache.ts). Read again whenever the screen
 * comes back, so a routine made from the list, a form or an approved card shows at once.
 */
export function useRoutines(orgId: string | null, agentId: string | null) {
  const key = orgId && agentId ? `routines:${orgId}:${agentId}` : null;
  const fetch = useCallback(() => listRoutines(supabase, orgId!, agentId!), [orgId, agentId]);
  const { data, loading, error, ready, reload } = useCached<Routine[]>(key, key ? fetch : null, []);

  // The mount reads already; coming back to the screen reads again.
  const mounted = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (mounted.current) void reload();
      mounted.current = true;
    }, [reload]),
  );

  /** Reads again after a change made here: a read already on its way is from before it, and would undo what is shown. */
  const changed = useCallback(async () => {
    if (key) await readsSettled(key);
    await reload();
  }, [key, reload]);

  return { items: data, loading, error: error ? READ_FAILED : null, ready, reload, changed };
}
