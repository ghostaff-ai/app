import type { Decision } from '@ghostaff/shared';
import { answerDecision, answerPhotoProposal, decideAction, type EngineAccess } from '@ghostaff/shared/services';
import { supabase } from './supabase';

/**
 * Answers a card with «ok» or «no» (with options, «ok» and the option chosen), wherever it is
 * answered: the deck, or the card's own screen (card-screen.md, PR 1). An agent's action and a
 * photo's proposal go through the engine, as the person, and run at once; a decision is written
 * in the database, and the sync hands it to the agent. «Más tarde» is the deck's, not an answer.
 */
export async function answerCard(engine: EngineAccess | null, card: Decision, kind: 'ok' | 'no', option?: string): Promise<void> {
  if (card.proposal) {
    await answerPhotoProposal(signedIn(engine), card.proposal.agentId, card.proposal.title, kind === 'ok' ? 'add' : 'decline');
  } else if (card.action) {
    await decideAction(signedIn(engine), card.action.id, kind === 'ok' ? 'approve' : 'reject');
  } else {
    await answerDecision(supabase, { decisionId: card.id, ...(option ? { option } : { answer: kind }) });
  }
}

function signedIn(engine: EngineAccess | null): EngineAccess {
  if (!engine) throw new Error('No hay sesión: vuelve a entrar.');
  return engine;
}
