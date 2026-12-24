import type { Answer, Decision } from '@ghostaff/shared';
import { answerPhotoProposal, decideAction, type EngineAccess } from '@ghostaff/shared/services';
import { giveAnswer } from './giveAnswer';
import { count } from './usage';

/**
 * Answers a card with «ok» or «no» (with options, «ok» and the option chosen), wherever it is
 * answered: the deck, or the card's own screen (card-screen.md, PR 1). An agent's action and a
 * photo's proposal go through the engine, as the person, and run at once; a decision is written
 * in the database, and handed to the agent once it can no longer be taken back. «Más tarde» is the deck's, not an answer.
 * A decision also takes `nota`: the person's words as the answer, given as its note.
 */
export async function answerCard(
  engine: EngineAccess | null,
  card: Decision,
  kind: Answer,
  option?: string,
  /** A decision's: the person's words to the agent, and a rule's text as signed. */
  words: { note?: string; signedText?: string } = {},
): Promise<void> {
  if (kind === 'nota' && (card.proposal || card.action)) throw new Error('Esto se responde con sí o no.');
  if (card.proposal) {
    await answerPhotoProposal(signedIn(engine), card.proposal.agentId, card.proposal.title, kind === 'ok' ? 'add' : 'decline');
    count(card.orgId, 'widget_answered', { answer: kind === 'ok' ? 'add' : 'decline' });
  } else if (card.action) {
    const ran = await decideAction(signedIn(engine), card.action.id, kind === 'ok' ? 'approve' : 'reject');
    if (ran.status === 'failed') throw new ActionFailed(ran.result ?? '');
  } else {
    await giveAnswer(engine, {
      decisionId: card.id,
      ...(option ? { option } : { answer: kind }),
      ...(words.note ? { note: words.note } : {}),
      ...(words.signedText && kind === 'ok' ? { signedText: words.signedText } : {}),
    });
  }
}

/**
 * An approved action that ran and failed: it no longer waits (it can't be tried again from the
 * card), and what went wrong is the engine's own words, said rather than passed off as done.
 */
export class ActionFailed extends Error {
  constructor(readonly result: string) {
    super(result ? `Se intentó y no salió: ${result}` : 'Se intentó y no salió.');
    this.name = 'ActionFailed';
  }
}

function signedIn(engine: EngineAccess | null): EngineAccess {
  if (!engine) throw new Error('No hay sesión: vuelve a entrar.');
  return engine;
}
