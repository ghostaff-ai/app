import type { AgentPhoto, AgentRun, Decision } from '@ghostaff/shared';
import { cardOrigin, type CardOriginView, decisionMessage, getAgentPhoto, listAgentRuns } from '@ghostaff/shared/services';
import { describeError } from '@ghostaff/shared';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

/** How far back «Últimamente» looks under a card, and how much of it shows. */
const RECENT_DAYS = 7;
const RECENT_RUNS = 3;

export interface CardOriginState {
  /** The conversation it started in; null when it started in none the person sees, undefined while loading. */
  view: CardOriginView | null | undefined;
  /** Why the conversation couldn't be read. */
  error: string | null;
  /** For a photo proposal, the agent's photo as it is now. */
  photo: AgentPhoto | null;
  /** What the agent's runs of the last week say they did. */
  runs: AgentRun[];
}

/**
 * Everything under a card's answer (card-screen.md, PR 4): the conversation it started in, the photo a proposal
 * would join, and what the agent did lately. The photo and the runs are extras: on an error the screen shows
 * without them. The conversation's error is said where it would be.
 */
export function useCardOrigin(card: Pick<Decision, 'id' | 'orgId' | 'origin' | 'agent' | 'proposal'>): CardOriginState {
  const [state, setState] = useState<CardOriginState>({ view: undefined, error: null, photo: null, runs: [] });
  const origin = card.origin ?? null;
  const originKey = origin ? JSON.stringify(origin) : '';
  const agentId = card.proposal?.agentId ?? card.agent?.id ?? null;
  const isProposal = !!card.proposal;

  useEffect(() => {
    let alive = true;
    setState({ view: undefined, error: null, photo: null, runs: [] });
    const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
    const started = async () => {
      const from = origin ?? (isProposal ? null : await decisionMessage(supabase, card.orgId, card.id));
      return from ? cardOrigin(supabase, from) : null;
    };
    void Promise.all([
      started().then((v) => ({ v, e: null }), (e: unknown) => ({ v: null, e: describeError(e).text })),
      isProposal && agentId ? getAgentPhoto(supabase, agentId).catch(() => null) : Promise.resolve(null),
      agentId ? listAgentRuns(supabase, agentId, since, RECENT_RUNS).catch(() => [] as AgentRun[]) : Promise.resolve([] as AgentRun[]),
    ]).then(([o, photo, runs]) => {
      if (alive) setState({ view: o.v, error: o.e, photo, runs });
    });
    return () => {
      alive = false;
    };
    // The origin by value: a card read again is a new object with the same origin.
  }, [card.id, card.orgId, originKey, agentId, isProposal]);

  return state;
}
