import { describeError, type Answer, type Decision } from '@ghostaff/shared';
import { askAboutDecision, askAboutProposal, type EngineAccess, postMessage } from '@ghostaff/shared/services';
import type { Href } from 'expo-router';
import { answerCard } from './answerCard';
import { letAgentAnswer } from './hooks/useChat';
import { sendThrough } from './outbox';
import { replyFailed } from './replyFailures';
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

/**
 * Writes `body` to the agent about `card`, quoting it, and asks the agent to answer; returns the chat to
 * open, where the reply arrives, and the thread. A decision or a photo proposal is quoted as a part the engine
 * reads to the agent; an action is quoted by its question in the conversation where its card is. With `reply:
 * false` the agent isn't asked yet: words sent with an answer wait for the answer (`askToReply` after it).
 */
export async function writeAboutCard(
  engine: EngineAccess | null,
  card: About,
  body: string,
  opts: { reply?: boolean } = {},
): Promise<{ to: Href; threadId: string }> {
  const to = chatOf(card);
  if (!to) throw new Error('Nadie a quien escribir sobre esto.');
  const m = card.proposal
    ? await askAboutProposal(supabase, card.proposal.agentId, card.proposal.title, body)
    : card.action
      ? await postMessage(supabase, card.action.threadId, body, card.question)
      : await askAboutDecision(supabase, card.id, body);
  if (opts.reply !== false) askToReply(engine, m.threadId);
  return { to, threadId: m.threadId };
}

/**
 * The same, without waiting (AGENTS.md, «It feels instant»): returns the chat to open now, where the words show
 * being sent (outbox.ts), and the agent is asked to answer once they are stored. If they fail, that chat says so
 * and, with `draft` (its box's draft key), gives them back to its box. Null when there is no one to write to.
 */
export function sendAboutCard(engine: EngineAccess | null, card: About, body: string, draft: (chat: string) => string | null): Href | null {
  const to = chatOf(card);
  if (!to) return null;
  const agentId = card.proposal?.agentId ?? (card.action ? null : card.agent?.id ?? null);
  const dest = agentId ? `agent:${agentId}` : `thread:${card.action!.threadId}`;
  void sendThrough(
    dest,
    body,
    () =>
      card.proposal
        ? askAboutProposal(supabase, card.proposal.agentId, card.proposal.title, body)
        : card.action
          ? postMessage(supabase, card.action.threadId, body, card.question)
          : askAboutDecision(supabase, card.id, body),
    { draft: agentId ? draft(`agent:${agentId}`) : null, describe: (e) => describeError(e).text },
  ).then((m) => m && askToReply(engine, m.threadId));
  return to;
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
