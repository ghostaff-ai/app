import { type Answer, type Decision, RULE_KIND } from '@ghostaff/shared';
import type { Href } from 'expo-router';

// The decision deck's small rules (docs/decisions/three-tabs.md, decision
// 7): which cards are in it, which may be swiped, and when «Más tarde» brings
// a card back.

/** Where a card opens: each kind on its own screen, laid out the same (card-screen.md, decision 1). */
export function decisionHref(d: Pick<Decision, 'id' | 'action' | 'proposal'>): Href {
  if (d.proposal) return `/decision/foto/${d.proposal.agentId}`;
  return d.action ? `/decision/accion/${d.action.id}` : `/decision/${d.id}`;
}

/** How many decisions wait for an answer now, beside the tab's name: not those held for the next morning. */
export const waitingNow = (decisions: Decision[]): number => decisions.filter((d) => !d.answer && !d.held).length;

/** How far a card must travel, in px, for a swipe to count: sideways to answer or leave it for tomorrow, down to pass. */
export const SWIPE_DISTANCE = 120;

/**
 * Today's queue with the cards passed over by a swipe down at its end, in the order they were passed
 * (empresa-equipo-decision.md, decision 7). Kept on this screen only: nothing is stored, so the next
 * visit starts in the inbox's order again.
 */
export function withPassed(cards: Decision[], passed: readonly string[]): Decision[] {
  if (!passed.length) return cards;
  const at = new Map(passed.map((id, i) => [id, i]));
  const first = cards.filter((d) => !at.has(d.id));
  const last = cards.filter((d) => at.has(d.id)).sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  return [...first, ...last];
}

/** When «Más tarde» brings a card back: tomorrow at 8:00, the person's own time. */
export function tomorrowMorning(now = new Date()): Date {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 8, 0, 0, 0);
  return t;
}

/**
 * The cards, in the inbox's order (sortInbox: the nearest deadline first, then
 * the newest): what waits for an answer, without what the person put aside,
 * or waits for their next morning (`held`), unless they asked to see those now. `gone` are the cards answered or put
 * aside on this screen, before the list reloads.
 */
export function deckOf(decisions: Decision[], aside: Record<string, string>, opts: { showAside?: boolean; gone?: ReadonlySet<string> } = {}): Decision[] {
  return decisions.filter((d) => !d.answer && !d.closedAt && !opts.gone?.has(d.id) && (opts.showAside || !(d.held || aside[d.id])));
}

/** The waiting cards that come back in the morning: put aside, or past the questions of the day. */
export function cardsAside(decisions: Decision[], aside: Record<string, string>): Decision[] {
  return decisions.filter((d) => !d.answer && !d.closedAt && (d.held || aside[d.id]));
}

/** What Decisiones says of them: the person left them, or their day's questions are done and the rest wait. */
export function asideLine(cards: Decision[]): string {
  const n = cards.length;
  if (cards.some((d) => d.held)) return `${n} más ${n === 1 ? 'espera' : 'esperan'} a mañana por la mañana.`;
  return n === 1 ? 'Dejaste una para más tarde. Vuelve mañana por la mañana.' : `Dejaste ${n} para más tarde. Vuelven mañana por la mañana.`;
}

/**
 * Whether a card may be answered with a swipe. A rule is signed, in its own
 * words, on its own screen; a high-stakes one is chosen, not swiped
 * (decision-model.md, decision 3); nor is an agent's action, nor a photo's
 * proposal, which run at once and cannot be undone; everything else takes the agent's pick.
 */
export function canSwipe(d: Decision): boolean {
  // With options and no pick, a right swipe would have nothing to take.
  return d.kind !== RULE_KIND && !d.highStakes && !d.action && !d.proposal && (!d.options.length || !!d.recommendedOption);
}

/** Whether a decision is answered from its card in a chat: not a rule, nor a high-stakes one, nor one that no longer waits. */
export function answersInChat(d: Decision): boolean {
  return !d.answer && !d.closedAt && d.kind !== RULE_KIND && !d.highStakes;
}

/** What a swipe right gives: exactly what the pick's button gives, or nothing when the card can't be swiped. */
export function swipeRight(d: Decision): Choice | null {
  if (!canSwipe(d)) return null;
  return answersOf(d).find((a) => a.pick) ?? null;
}

/** The main button's words: the action the agent recommends, as a verb. */
export function pickLabel(d: Decision): string {
  if (d.kind === RULE_KIND) return 'Firmar la regla';
  const pick = d.options.find((o) => o.id === d.recommendedOption);
  if (pick) return pick.text;
  return d.recommendation?.trim() || (d.toDo ? 'Hecho' : 'OK');
}

/** One way to answer a card: its button's words, what it sends, and whether it is the agent's pick. */
export interface Choice {
  label: string;
  answer: Answer;
  option?: string;
  pick: boolean;
  /** What happens with it, in one sentence, when the agent said. */
  if?: string;
}

/**
 * The answers a card offers: each option as the agent wrote them
 * (decision-model.md, decision 2), or «No» and the pick, in the order the chat
 * shows them (the card's own: answersOf). A high-stakes yes-or-no reads «No» and «Sí», so the button does not
 * give the pick away.
 */
export function choicesOf(d: Decision): Choice[] {
  // «Pendiente de ti» (agent-pings.md, slice 2): one button, done; anything else is said in words.
  if (d.toDo) return [{ label: pickLabel(d), answer: 'ok', pick: true, ...(d.ifYes ? { if: d.ifYes } : {}) }];
  if (d.options.length) {
    return d.options.map((o) => ({
      label: o.text,
      answer: o.id === d.recommendedOption ? 'ok' : 'no',
      option: o.id,
      pick: o.id === d.recommendedOption,
      ...(o.if ? { if: o.if } : {}),
    }));
  }
  return [
    { label: 'No', answer: 'no', pick: false, ...(d.ifNo ? { if: d.ifNo } : {}) },
    { label: d.highStakes ? 'Sí' : pickLabel(d), answer: 'ok', pick: true, ...(d.ifYes ? { if: d.ifYes } : {}) },
  ];
}

/** An answer as its button shows it. */
export interface AnswerButton extends Choice {
  /** `ok`, `no` or the option's id. Its testID is `choice-<key>`. */
  key: string;
  /** The agent's pick, drawn as the main button. Never on a high-stakes card, which doesn't give it away. */
  primary: boolean;
}

/**
 * The buttons of a card, one under another, each with what happens with it (decision-card-colours.md): the options in
 * the agent's order, or the pick of a yes or no and then the no. An action is approved, a photo's proposal added.
 */
export function answersOf(d: Decision): AnswerButton[] {
  const choices = choicesOf(d);
  return (d.options.length ? choices : [...choices].reverse()).map((c) => ({
    ...c,
    ...(c.answer === 'no' && d.proposal ? { label: 'Ahora no' } : {}),
    // An agent that named no pick leaves «OK», which answers no question.
    ...(c.label === 'OK' ? { label: 'Sí' } : {}),
    key: c.option ?? c.answer,
    primary: c.pick && !d.highStakes,
  }));
}

/**
 * A decision answered with the person's own words, sent from the box (Álvaro, 2026-12-13): neither yes nor no, the
 * words are the answer. Only a decision takes it; an action or a photo's proposal is yes or no.
 */
export const IN_WORDS: Choice = { label: 'Con tus palabras', answer: 'nota', pick: false };

/** The words for an answer once given: the option, or «no», or the pick, or that it was in words. */
export function answeredLabel(d: Decision, c: Pick<Choice, 'answer' | 'option'>): string {
  if (c.answer === 'nota') return 'con tus palabras';
  if (c.option) return d.options.find((o) => o.id === c.option)?.text ?? c.option;
  return c.answer === 'no' ? 'no' : pickLabel(d);
}
