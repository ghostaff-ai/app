// A person's push switches (../pushSettings.ts): read through row-level security, which shows each person
// only their own, and changed only through the database's functions, which check who is calling.

import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_DAILY_PUSH_HOUR, type PushKind, type PushSettings, type PushSwitch } from '../pushSettings';

/** The signed-in person's switches, in every organisation they belong to. */
export async function getPushSettings(client: SupabaseClient): Promise<PushSettings> {
  const [prefs, mutes] = await Promise.all([
    client.from('push_preferences').select('paused, daily_hour').maybeSingle(),
    client.from('push_mutes').select('org_id, agent_id, kind'),
  ]);
  if (prefs.error) throw prefs.error;
  if (mutes.error) throw mutes.error;
  const p = prefs.data as { paused: boolean; daily_hour: number } | null;
  return {
    paused: p?.paused ?? false,
    dailyHour: p?.daily_hour ?? DEFAULT_DAILY_PUSH_HOUR,
    mutes: ((mutes.data ?? []) as Array<{ org_id: string; agent_id: string | null; kind: PushKind }>).map((m) => ({
      orgId: m.org_id,
      agentId: m.agent_id,
      kind: m.kind,
    })),
  };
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
