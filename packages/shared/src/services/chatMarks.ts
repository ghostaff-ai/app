// A person's marks on their chats in one organisation (../chatMarks.ts): read through row-level security, which
// shows each person only their own, and changed only through the database's functions, which check who calls.

import type { SupabaseClient } from '@supabase/supabase-js';
import { type ChatMark, muteHolds } from '../chatMarks';

/** The signed-in person's pins, unread marks and silences on this organisation's chats; unmarked chats are left out. */
export async function listChatMarks(client: SupabaseClient, orgId: string): Promise<ChatMark[]> {
  const [marks, mutes] = await Promise.all([
    client.from('chat_marks').select('agent_id, pinned_at, unread').eq('org_id', orgId),
    client.from('push_mutes').select('agent_id, until').eq('org_id', orgId).eq('kind', 'chat'),
  ]);
  if (marks.error) throw marks.error;
  if (mutes.error) throw mutes.error;
  const out = new Map<string | null, ChatMark>();
  const entry = (agentId: string | null) => {
    const found = out.get(agentId) ?? { agentId, pinnedAt: null, unread: false, muted: null };
    out.set(agentId, found);
    return found;
  };
  for (const m of (marks.data ?? []) as Array<{ agent_id: string | null; pinned_at: string | null; unread: boolean }>) {
    if (m.pinned_at === null && !m.unread) continue;
    Object.assign(entry(m.agent_id), { pinnedAt: m.pinned_at, unread: m.unread });
  }
  for (const m of (mutes.data ?? []) as Array<{ agent_id: string | null; until: string | null }>) {
    if (muteHolds(m)) entry(m.agent_id).muted = m.until ?? 'always';
  }
  return [...out.values()];
}

/** Pins or unpins one of the signed-in person's agent chats; a fourth pin is refused («Solo puedes fijar 3 chats»). */
export async function setChatPinned(client: SupabaseClient, s: { orgId: string; agentId: string; pinned: boolean }): Promise<void> {
  const { error } = await client.rpc('set_chat_pinned', { target_org: s.orgId, target_agent: s.agentId, pin: s.pinned });
  if (error) throw error;
}

/**
 * Marks one of the signed-in person's chats (an agent's, or General with `agentId` null) unread until they open
 * it; `unread` false clears that and reads the chat up to now, as opening it does.
 */
export async function setChatUnread(client: SupabaseClient, s: { orgId: string; agentId: string | null; unread: boolean }): Promise<void> {
  const { error } = await client.rpc('set_chat_unread', { target_org: s.orgId, target_agent: s.agentId, mark: s.unread });
  if (error) throw error;
}
