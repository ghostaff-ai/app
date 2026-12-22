// How much each agent decides alone (../autonomy.ts): read for the agents the caller may see, changed by
// owners only. The database checks both (list_agent_autonomy, set_agent_autonomy), and
// the same for the standing rules an owner signed for an agent (agent_rules_in_force, end_agent_rule).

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

/** A standing rule in force: an owner signed it in the app, and nobody took it back or ended it. */
export interface AgentRule {
  /** The decision it was signed in: its id. */
  decisionId: string;
  agentId: string;
  text: string;
  signedBy: string | null;
  signedAt: string;
}

/** The rules in force of the organisation's visible agents, oldest first. */
export async function listAgentRules(client: SupabaseClient, orgId: string): Promise<AgentRule[]> {
  const { data, error } = await client.rpc('agent_rules_in_force', { target_org: orgId });
  if (error) throw error;
  return ((data ?? []) as Array<{ decision_id: string; agent_id: string; signed_text: string; signed_by_name: string | null; signed_at: string }>).map((r) => ({
    decisionId: r.decision_id,
    agentId: r.agent_id,
    text: r.signed_text,
    signedBy: r.signed_by_name,
    signedAt: r.signed_at,
  }));
}

/** Ends a rule in force: the agent asks again. Owners only. */
export async function endAgentRule(client: SupabaseClient, decisionId: string): Promise<void> {
  const { error } = await client.rpc('end_agent_rule', { target_decision: decisionId });
  if (error) throw error;
}
