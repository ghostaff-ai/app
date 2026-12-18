import type { Agent } from '@ghostaff/shared';
import { listAgents } from '@ghostaff/shared/services';
import { useCallback } from 'react';
import { useCached } from '../cache';
import { supabase } from '../supabase';

/** An organisation's agents, read from the database as the signed-in person: shown at once from what was read last (cache.ts). */
export function useAgents(orgId: string | null) {
  const fetch = useCallback(() => listAgents(supabase, orgId!), [orgId]);
  const { data, ...rest } = useCached<Agent[]>(orgId ? `agents:${orgId}` : null, orgId ? fetch : null, []);
  return { items: data, ...rest };
}
