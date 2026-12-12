// Holding a chat in Equipo, as in WhatsApp (chat-like-whatsapp.md, 2026-12-12): pin it, silence it, mark it
// unread. Each is one person's own view of one chat (an agent's, or General with no agent), private to them
// (migration 20261212900000_chat_list_menu.sql). Silencing is a push switch with an end (push_mutes, kind
// 'chat'); pins and the unread mark are chat_marks.

/** How many chats a person may pin in one organisation, as in WhatsApp. */
export const MAX_PINNED_CHATS = 3;

/** «Silenciar»'s lengths, as the database takes them. */
export const CHAT_MUTE_LENGTHS = ['eight_hours', 'week', 'always'] as const;
export type ChatMuteLength = (typeof CHAT_MUTE_LENGTHS)[number];

/** What each length is called in the menu. */
export const CHAT_MUTE_NAMES: Record<ChatMuteLength, string> = {
  eight_hours: '8 horas',
  week: '1 semana',
  always: 'Siempre',
};

/** A chat silenced by its person: `until` null is «Siempre». */
export interface ChatMute {
  orgId: string;
  /** Null is General. */
  agentId: string | null;
  until: string | null;
}

/** One person's marks on one chat; a chat with none has no entry. */
export interface ChatMark {
  /** Null is General. */
  agentId: string | null;
  /** When pinned: pinned chats go first, in this order. */
  pinnedAt: string | null;
  /** «Marcar como no leído», until the person opens the chat. */
  unread: boolean;
  /** Silenced until (an ISO time), or for good (`'always'`); null when it isn't. */
  muted: string | 'always' | null;
}

/** Whether a silence still holds at `now`. */
export function muteHolds(m: { until: string | null }, now = Date.now()): boolean {
  return m.until === null || Date.parse(m.until) > now;
}

/** The marks of one chat (an agent's, or General with null), or an unmarked chat's. */
export function markOf(marks: readonly ChatMark[], agentId: string | null): ChatMark {
  return marks.find((m) => m.agentId === agentId) ?? { agentId, pinnedAt: null, unread: false, muted: null };
}

/** How many of these agents' chats are pinned: only agents still on the list count, as in the database. */
export function pinnedCount(marks: readonly ChatMark[], agentIds: readonly string[]): number {
  return marks.filter((m) => m.pinnedAt !== null && m.agentId !== null && agentIds.includes(m.agentId)).length;
}
