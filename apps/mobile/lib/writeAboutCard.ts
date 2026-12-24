import type { Answer, Decision } from '@ghostaff/shared';
import { type EngineAccess, sendWords } from '@ghostaff/shared/services';
import { randomUUID } from 'expo-crypto';
import type { Href } from 'expo-router';
import { answerCard } from './answerCard';
import { letAgentAnswer } from './hooks/useChat';
import { replyFailed } from './replyFailures';
import { type About as QuotedCard, type Destination, enqueueWords } from './sendQueue';
import { supabase } from './supabase';

type About = Pick<Decision, 'id' | 'question' | 'agent' | 'action' | 'proposal'>;

/**
 * Where a card's words go, in the person's own words (card-screen.md, PR 3): the chat of the agent that
 * asked, with the card quoted, or the conversation an action came from. Null when no agent row asked, so
 * there is no one to write to.
 */
export function chatOf(card: About): Href | null {
  if (card.proposal) return `/chat/${card.proposal.agentId}`;
  if (card.action) return `/conversacion/${card.action.threadId}`;
  return card.agent ? `/chat/${card.agent.id}` : null;
}

/** Where a card's words are sent and what they quote; null when there is no one to write to. */
function aboutCard(card: About): { dest: Destination; about: QuotedCard } | null {
  if (card.proposal) return { dest: `agent:${card.proposal.agentId}`, about: { proposal: card.proposal.title } };
  if (card.action) return { dest: `thread:${card.action.threadId}`, about: { actionId: card.action.id } };
  return card.agent ? { dest: `agent:${card.agent.id}`, about: { decisionId: card.id, question: card.question } } : null;
}

/**
 * Writes `body` to the agent about `card`, quoting it, and asks the agent to answer; returns the chat to
 * open, where the reply arrives, and the thread. A decision or a photo proposal is quoted as a part the engine
 * reads to the agent; an action, by the message its card is in, in that conversation. With `reply:
 * false` the agent isn't asked yet: words sent with an answer wait for the answer (`askToReply` after it).
 */
export async function writeAboutCard(
  engine: EngineAccess | null,
  card: About,
  body: string,
  opts: { reply?: boolean } = {},
): Promise<{ to: Href; threadId: string }> {
  const to = chatOf(card);
  const at = aboutCard(card);
  if (!to || !at) throw new Error('Nadie a quien escribir sobre esto.');
  const id = at.dest.slice(at.dest.indexOf(':') + 1);
  const m = await sendWords(supabase, {
    id: randomUUID(),
    body,
    to: at.dest.startsWith('agent:') ? { agentId: id } : { threadId: id },
    ...('decisionId' in at.about ? { decisionId: at.about.decisionId } : at.about),
  });
  if (opts.reply !== false) askToReply(engine, m.threadId);
  return { to, threadId: m.threadId };
}

/**
 * The same, without waiting (AGENTS.md, «It feels instant»): the words wait in the chat it returns, to open now, and
 * go by themselves (sendQueue.ts), which asks the agent to answer. Null when there is no one to write to.
 */
export async function sendAboutCard(me: string, card: About, body: string): Promise<Href | null> {
  const at = aboutCard(card);
  if (!at) return null;
  await enqueueWords(me, at.dest, body, { about: at.about });
  return chatOf(card);
}

/** Asks the agent to answer in `threadId`; a failure is told to that chat (replyFailures.ts). */
export function askToReply(engine: EngineAccess | null, threadId: string): void {
  if (!engine) {
    replyFailed(threadId, 'No hay sesión: vuelve a entrar.');
    return;
  }
  letAgentAnswer(engine, threadId, (e) => replyFailed(threadId, e));
}

/**
 * Answers a card with the person's words, wherever it is answered (the deck or the card's own screen;
 * card-screen.md, decision 5). A decision takes them as its note, and a rule its signed text. For an
 * action or a photo's proposal they are posted first, while the card is still there to quote, and
 * the agent is asked to reply once the answer is in, or failed: the words are in its chat either way.
 */
export async function answerWithWords(
  engine: EngineAccess | null,
  card: Decision,
  kind: Answer,
  option?: string,
  words: { note?: string; signedText?: string } = {},
): Promise<void> {
  const note = words.note?.trim() || undefined;
  if (!card.action && !card.proposal) {
    await answerCard(engine, card, kind, option, { ...(note ? { note } : {}), ...(words.signedText ? { signedText: words.signedText } : {}) });
    return;
  }
  let posted: string | null = null;
  try {
    if (note) posted = (await writeAboutCard(engine, card, note, { reply: false })).threadId;
    await answerCard(engine, card, kind);
  } finally {
    if (posted) askToReply(engine, posted);
  }
}
