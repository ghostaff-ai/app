// A person's push switches (../pushSettings.ts): read through row-level security, which shows each person
// only their own, and changed only through the database's functions, which check who is calling.

import type { Db } from '../db';
import { type ChatMuteLength, muteHolds } from '../chatMarks';
import { type AgentAviso, DEFAULT_DAILY_PUSH_HOUR, type PushKind, type PushSettings, type PushSwitch } from '../pushSettings';

/** The signed-in person's switches, in every organisation they belong to. */
export async function getPushSettings(client: Db): Promise<PushSettings> {
  const [prefs, mutes, follows, bells] = await Promise.all([
    client.from('push_preferences').select('paused, daily_hour').maybeSingle(),
    client.from('push_mutes').select('org_id, agent_id, kind, until, aviso_id'),
    client.from('push_follows').select('org_id, agent_id, follows'),
    client.from('program_bells').select('program_id'),
  ]);
  if (prefs.error) throw prefs.error;
  if (mutes.error) throw mutes.error;
  if (follows.error) throw follows.error;
  if (bells.error) throw bells.error;
  const p = prefs.data as { paused: boolean; daily_hour: number } | null;
  const rows = (mutes.data ?? []) as Array<{ org_id: string; agent_id: string | null; kind: PushKind | 'chat' | 'aviso'; until: string | null; aviso_id: string | null }>;
  return {
    paused: p?.paused ?? false,
    dailyHour: p?.daily_hour ?? DEFAULT_DAILY_PUSH_HOUR,
    mutes: rows
      .filter((m): m is typeof m & { kind: PushKind } => m.kind !== 'chat' && m.kind !== 'aviso')
      .map((m) => ({ orgId: m.org_id, agentId: m.agent_id, kind: m.kind })),
    follows: ((follows.data ?? []) as Array<{ org_id: string; agent_id: string; follows: boolean }>).map((f) => ({
      orgId: f.org_id,
      agentId: f.agent_id,
      on: f.follows,
    })),
    chatMutes: rows
      .filter((m) => m.kind === 'chat' && muteHolds(m))
      .map((m) => ({ orgId: m.org_id, agentId: m.agent_id, until: m.until })),
    avisoMutes: rows.filter((m) => m.kind === 'aviso' && m.aviso_id).map((m) => m.aviso_id!),
    programBells: (bells.data ?? []).map((b) => b.program_id),
  };
}

/** The signed-in person hears what an agent says in its chat, or stops hearing it. */
export async function setAgentFollow(client: Db, agentId: string, on: boolean): Promise<void> {
  const { error } = await client.rpc('set_agent_follow', { target_agent: agentId, turn_on: on });
  if (error) throw error;
}

/**
 * Silences one of the signed-in person's chats (an agent's, or General with `agentId` null) for 8 hours, a
 * week or always; `length` null lifts it. Their pushes from it stop until then (wants_push).
 */
export async function setChatMute(client: Db, s: { orgId: string; agentId: string | null; length: ChatMuteLength | null }): Promise<void> {
  const { error } = await client.rpc('set_chat_muted', { target_org: s.orgId, target_agent: s.agentId, mute_for: s.length });
  if (error) throw error;
}

/** Switches one of the signed-in person's pushes on or off, in one organisation. */
export async function setPushSwitch(client: Db, s: PushSwitch): Promise<void> {
  const { error } = await client.rpc('set_push_switch', {
    target_org: s.orgId,
    target_agent: s.agentId,
    push_kind: s.kind,
    turn_on: s.on,
  });
  if (error) throw error;
}

/** Pauses every push of the signed-in person, or resumes them. */
export async function setPushPaused(client: Db, paused: boolean): Promise<void> {
  const { error } = await client.rpc('set_push_paused', { pause: paused });
  if (error) throw error;
}

/** The hour (0–23, the phone's time zone) the signed-in person's daily summary arrives at. */
export async function setDailyPushHour(client: Db, hour: number): Promise<void> {
  const { error } = await client.rpc('set_daily_push_hour', { hour });
  if (error) throw error;
}

/** The signed-in person is told of a programme's new episodes, or stops being. */
export async function setProgramBell(client: Db, programId: string, on: boolean): Promise<void> {
  const { error } = await client.rpc('set_program_bell', { program: programId, turn_on: on });
  if (error) throw error;
}

/** The programmes of an organisation the person may see, by name: what their bells are of. */
export async function listProgramNames(client: Db, orgId: string): Promise<Array<{ id: string; agentId: string; name: string }>> {
  const { data, error } = await client.from('programs').select('id, agent_id, name').eq('org_id', orgId).order('name');
  if (error) throw error;
  return (data ?? []).map((p) => ({ id: p.id, agentId: p.agent_id, name: p.name }));
}

// Avisos ---------------------------------------------------------------------------------------------------------

const AVISO_COLUMNS = 'id, org_id, agent_id, key, label, created_by';
type AvisoRow = { id: string; org_id: string; agent_id: string; key: string; label: string; created_by: string | null };
const avisoFromRow = (r: AvisoRow): AgentAviso => ({ id: r.id, orgId: r.org_id, agentId: r.agent_id, key: r.key, label: r.label, createdBy: r.created_by });

/** The avisos of one agent, or of every agent of an organisation the person may see, oldest first. */
export async function listAgentAvisos(client: Db, scope: { agentId: string } | { orgId: string }): Promise<AgentAviso[]> {
  let q = client.from('agent_avisos').select(AVISO_COLUMNS);
  q = 'agentId' in scope ? q.eq('agent_id', scope.agentId) : q.eq('org_id', scope.orgId);
  const { data, error } = await q.order('created_at');
  if (error) throw error;
  return ((data ?? []) as AvisoRow[]).map(avisoFromRow);
}

/** Makes an aviso for an agent the signed-in person may talk to, as its creator; its id. */
export async function createAgentAviso(client: Db, a: { agentId: string; key: string; label: string }): Promise<string> {
  const { data, error } = await client.rpc('create_agent_aviso', { target_agent: a.agentId, aviso_key: a.key, aviso_label: a.label });
  if (error) throw error;
  return data as string;
}

/** Deletes an aviso: its creator or an owner. */
export async function deleteAgentAviso(client: Db, avisoId: string): Promise<void> {
  const { error } = await client.rpc('delete_agent_aviso', { target_aviso: avisoId });
  if (error) throw error;
}

/** Switches one aviso on or off for the signed-in person. */
export async function setAvisoSwitch(client: Db, avisoId: string, on: boolean): Promise<void> {
  const { error } = await client.rpc('set_aviso_switch', { target_aviso: avisoId, turn_on: on });
  if (error) throw error;
}
