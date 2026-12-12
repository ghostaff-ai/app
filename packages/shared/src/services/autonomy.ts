// How much each agent decides alone (../autonomy.ts): read for the agents the caller may see, changed by
// owners only. The database checks both (list_agent_autonomy, set_agent_autonomy).

import type { SupabaseClient } from '@supabase/supabase-js';
import { type AgentAutonomy, autonomyLevel, type AutonomyLevel } from '../autonomy';

/** Every kind of thing the organisation's visible agents leave to a person, with its level. */
export async function listAgentAutonomy(client: SupabaseClient, orgId: string): Promise<AgentAutonomy[]> {
  const { data, error } = await client.rpc('list_agent_autonomy', { target_org: orgId });
  if (error) throw error;
  return ((data ?? []) as Array<{ agent_id: string; kind: string; title: string; level: string | null; current: boolean }>).map((r) => ({
    agentId: r.agent_id,
    kind: r.kind,
    title: r.title,
    level: autonomyLevel(r.level),
    current: r.current,
  }));
}

/** Chooses how much an agent decides alone in one kind of thing; null takes the choice back. Owners only. */
export async function setAgentAutonomy(client: SupabaseClient, agentId: string, kind: string, level: AutonomyLevel | null): Promise<void> {
  const { error } = await client.rpc('set_agent_autonomy', { target_agent: agentId, target_kind: kind, new_level: level });
  if (error) throw error;
}
