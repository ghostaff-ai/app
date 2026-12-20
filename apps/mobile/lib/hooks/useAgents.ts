import type { Agent } from '@ghostaff/shared';
import { listAgents } from '@ghostaff/shared/services';
import { useCallback } from 'react';
import { fetchShared, readsSettled, useCached } from '../cache';
import { supabase } from '../supabase';

/** An organisation's agents, read from the database as the signed-in person: shown at once from what was read last (cache.ts). */
export function useAgents(orgId: string | null) {
  const fetch = useCallback(() => listAgents(supabase, orgId!), [orgId]);
  const { data, ...rest } = useCached<Agent[]>(orgId ? `agents:${orgId}` : null, orgId ? fetch : null, []);
  return { items: data, ...rest };
}

/**
 * Reads the organisation's agents again for every screen showing them, after a change made elsewhere (a screen
 * pushed on top of the agent's page): a read begun before the change is waited out first, so it can't land after.
 */
export async function refreshAgents(orgId: string): Promise<void> {
  const key = `agents:${orgId}`;
  await readsSettled(key);
  await fetchShared(key, () => listAgents(supabase, orgId));
}
