// A person's push switches (../pushSettings.ts): read through row-level security, which shows each person
// only their own, and changed only through the database's functions, which check who is calling.

import type { SupabaseClient } from '@supabase/supabase-js';
import { type ChatMuteLength, muteHolds } from '../chatMarks';
import { DEFAULT_DAILY_PUSH_HOUR, type PushKind, type PushSettings, type PushSwitch } from '../pushSettings';

/** The signed-in person's switches, in every organisation they belong to. */
export async function getPushSettings(client: SupabaseClient): Promise<PushSettings> {
  const [prefs, mutes, follows] = await Promise.all([
    client.from('push_preferences').select('paused, daily_hour').maybeSingle(),
    client.from('push_mutes').select('org_id, agent_id, kind, until'),
    client.from('push_follows').select('org_id, agent_id, follows'),
  ]);
  if (prefs.error) throw prefs.error;
  if (mutes.error) throw mutes.error;
  if (follows.error) throw follows.error;
  const p = prefs.data as { paused: boolean; daily_hour: number } | null;
  const rows = (mutes.data ?? []) as Array<{ org_id: string; agent_id: string | null; kind: PushKind | 'chat'; until: string | null }>;
  return {
    paused: p?.paused ?? false,
    dailyHour: p?.daily_hour ?? DEFAULT_DAILY_PUSH_HOUR,
    mutes: rows
      .filter((m): m is typeof m & { kind: PushKind } => m.kind !== 'chat')
      .map((m) => ({ orgId: m.org_id, agentId: m.agent_id, kind: m.kind })),
    follows: ((follows.data ?? []) as Array<{ org_id: string; agent_id: string; follows: boolean }>).map((f) => ({
      orgId: f.org_id,
      agentId: f.agent_id,
      on: f.follows,
    })),
    chatMutes: rows
      .filter((m) => m.kind === 'chat' && muteHolds(m))
      .map((m) => ({ orgId: m.org_id, agentId: m.agent_id, until: m.until })),
  };
}

/** The signed-in person hears what an agent says in its chat, or stops hearing it. */
export async function setAgentFollow(client: SupabaseClient, agentId: string, on: boolean): Promise<void> {
  const { error } = await client.rpc('set_agent_follow', { target_agent: agentId, turn_on: on });
  if (error) throw error;
}

/**
 * Silences one of the signed-in person's chats (an agent's, or General with `agentId` null) for 8 hours, a
 * week or always; `length` null lifts it. Their pushes from it stop until then (wants_push).
 */
export async function setChatMute(client: SupabaseClient, s: { orgId: string; agentId: string | null; length: ChatMuteLength | null }): Promise<void> {
  const { error } = await client.rpc('set_chat_muted', { target_org: s.orgId, target_agent: s.agentId, mute_for: s.length });
  if (error) throw error;
}

/** Switches one of the signed-in person's pushes on or off, in one organisation. */
export async function setPushSwitch(client: SupabaseClient, s: PushSwitch): Promise<void> {
  const { error } = await client.rpc('set_push_switch', {
    target_org: s.orgId,
    target_agent: s.agentId,
    push_kind: s.kind,
    turn_on: s.on,
  });
  if (error) throw error;
}

/** Pauses every push of the signed-in person, or resumes them. */
export async function setPushPaused(client: SupabaseClient, paused: boolean): Promise<void> {
  const { error } = await client.rpc('set_push_paused', { pause: paused });
  if (error) throw error;
}

/** The hour (0–23, the phone's time zone) the signed-in person's daily summary arrives at. */
export async function setDailyPushHour(client: SupabaseClient, hour: number): Promise<void> {
  const { error } = await client.rpc('set_daily_push_hour', { hour });
  if (error) throw error;
}
