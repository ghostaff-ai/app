import type { Decision } from '@ghostaff/shared';
import { askAboutDecision, askAboutProposal, type EngineAccess, postMessage } from '@ghostaff/shared/services';
import type { Href } from 'expo-router';
import { letAgentAnswer } from './hooks/useChat';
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
 * open, where the reply arrives. A decision or a photo proposal is quoted as a part the engine reads to the
 * agent; an action is quoted by its question in the conversation where its card is.
 */
export async function writeAboutCard(engine: EngineAccess | null, card: About, body: string): Promise<Href> {
  const to = chatOf(card);
  if (!to) throw new Error('Nadie a quien escribir sobre esto.');
  const m = card.proposal
    ? await askAboutProposal(supabase, card.proposal.agentId, card.proposal.title, body)
    : card.action
      ? await postMessage(supabase, card.action.threadId, body, card.question)
      : await askAboutDecision(supabase, card.id, body);
  if (engine) letAgentAnswer(engine, m.threadId);
  return to;
}
