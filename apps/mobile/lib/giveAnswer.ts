import { type Decision, UNDO_SECONDS } from '@ghostaff/shared';
import { answerDecision, type AnswerInput, decisionAnswered, type EngineAccess } from '@ghostaff/shared/services';
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// A decision's answer, given from wherever it is shown, and the seconds it can be taken back. Those run on the
// database's clock, which refuses it after them, so a phone whose clock is off still offers it while it holds.

/** How far the database's clock is ahead of this phone's, as the last answer showed. */
let ahead = 0;
export const databaseNow = () => Date.now() + ahead;

/** Answers a decision, and tells the engine, so its agent goes on as soon as the answer can no longer be taken back. */
export async function giveAnswer(engine: EngineAccess | null, input: AnswerInput): Promise<Decision> {
  const sent = Date.now();
  const decision = await answerDecision(supabase, input);
  // From when it was sent: the wait for the reply never makes the undo look longer than it is.
  if (decision.answer) ahead = Date.parse(decision.answer.at) - sent;
  // Not waited for, nor said when it fails: the engine's own round finds the answer a few minutes later.
  if (engine) void decisionAnswered(engine, input.decisionId).catch(() => undefined);
  return decision;
}

/** How long `me` (their name in the organisation) can still take their answer back, in ms; 0 when they can't. */
export function takeBackLeft(d: Decision | null, me: string | null | undefined, now = databaseNow()): number {
  const a = d?.answer;
  if (!a || a.source !== 'app' || a.writtenBackAt || d.closedAt || a.byName !== me) return 0;
  return Math.max(0, Date.parse(a.at) + UNDO_SECONDS * 1000 - now);
}

/** Whether `me` can take their answer back now; the screen is drawn again when that ends. */
export function useCanTakeBack(d: Decision | null, me: string | null | undefined): boolean {
  const [, redraw] = useState(0);
  const left = takeBackLeft(d, me);
  const can = left > 0;
  const at = d?.answer?.at;
  useEffect(() => {
    if (!can) return;
    // A moment past the end, so the clock agrees it is over.
    const t = setTimeout(() => redraw((n) => n + 1), left + 50);
    return () => clearTimeout(t);
    // `left` is another on every draw; the end moves only with the answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [can, at]);
  return can;
}
