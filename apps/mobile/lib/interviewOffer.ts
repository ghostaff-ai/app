import type { ChatMessage } from '@ghostaff/shared';

// When the chat asks Dirección to offer its interview (direccion-goes-after-you.md): to a space that
// never had one, once per app session, and only in a chat that is already a conversation (someone
// wrote, and Dirección answered). A new space's chat opens with the interview itself: the engine begins
// it before Dirección's first message exists, and its first message isn't a conversation yet.

export interface OfferCheck {
  /** The space on screen. */
  orgId: string | null;
  /** The chat's agent; while you switch spaces it may still be the last space's. */
  agent: { id: string; orgId: string; isMain?: boolean } | undefined;
  canTalk: boolean;
  engineReady: boolean;
  /** The space's interview was read, and whether it has one. */
  loaded: boolean;
  hasInterview: boolean;
  messages: Pick<ChatMessage, 'authorKind' | 'state'>[];
  /** Spaces already asked about in this app session. */
  asked: ReadonlySet<string>;
}

export function shouldOfferInterview(c: OfferCheck): boolean {
  if (!c.orgId || !c.agent?.isMain || c.agent.orgId !== c.orgId) return false;
  if (!c.canTalk || !c.engineReady || !c.loaded || c.hasInterview || c.asked.has(c.orgId)) return false;
  const someoneWrote = c.messages.some((m) => m.authorKind === 'person');
  const itAnswered = c.messages.some((m) => m.authorKind === 'agent' && m.state === 'done');
  return someoneWrote && itAnswered;
}
