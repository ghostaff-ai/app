import type { Decision } from '@ghostaff/shared';
import { answeredLabel, answersOf, asideLine, canSwipe, cardsAside, choicesOf, deckOf, pickLabel, swipeRight, tomorrowMorning, waitingNow, withPassed } from '@/lib/deck';
import { askerOf } from '@/lib/team';

const d = (id: string, more: Partial<Decision> = {}): Decision => ({
  id,
  orgId: 'o',
  recordId: id,
  sourcePath: `por-decidir/${id}.yaml`,
  area: 'finanzas',
  kind: 'precio',
  question: `¿${id}?`,
  context: 'ctx',
  proposedBy: 'finanzas',
  createdOn: '2026-11-20',
  ruleProposal: null,
  recommendation: null,
  ifYes: null,
  ifNo: null,
  quote: null,
  sources: [],
  dueOn: null,
  options: [],
  recommendedOption: null,
  highStakes: false,
  agent: null,
  answer: null,
  closedAt: null,
  ...more,
});

const answered: NonNullable<Decision['answer']> = { answer: 'ok', byName: 'Ana', at: '2026-11-21T10:00:00Z', note: null, signedText: null, source: 'app', option: null, writtenBackAt: null };

describe('a «Pendiente de ti»', () => {
  it('offers one answer, done, on the main button, and reads it back as «Hecho»', () => {
    const todo = d('t', { toDo: true });
    expect(pickLabel(todo)).toBe('Hecho');
    expect(choicesOf(todo)).toEqual([{ label: 'Hecho', answer: 'ok', pick: true }]);
    expect(answersOf(todo)).toEqual([{ key: 'ok', label: 'Hecho', answer: 'ok', pick: true, primary: true }]);
    expect(swipeRight(todo)).toMatchObject({ answer: 'ok' });
    expect(answeredLabel(todo, { answer: 'ok' })).toBe('Hecho');
  });
});

describe('the decision deck', () => {
  it('brings a card back tomorrow at 8:00', () => {
    const t = tomorrowMorning(new Date(2026, 10, 30, 22, 15));
    expect([t.getFullYear(), t.getMonth(), t.getDate(), t.getHours(), t.getMinutes()]).toEqual([2026, 11, 1, 8, 0]);
  });

  it('holds what waits, without what was answered, closed, put aside or just gone', () => {
    const all = [d('a'), d('b', { answer: answered }), d('c', { closedAt: '2026-11-21' }), d('e'), d('f')];
    const aside = { e: '2026-11-25T07:00:00Z' };
    expect(deckOf(all, aside).map((x) => x.id)).toEqual(['a', 'f']);
    expect(deckOf(all, aside, { gone: new Set(['a']) }).map((x) => x.id)).toEqual(['f']);
    expect(deckOf(all, aside, { showAside: true }).map((x) => x.id)).toEqual(['a', 'e', 'f']);
    expect(cardsAside(all, aside).map((x) => x.id)).toEqual(['e']);
    expect(asideLine(cardsAside(all, aside))).toBe('Dejaste una para más tarde. Vuelve mañana por la mañana.');
  });

  it('leaves for the morning what is past the questions of the day, and does not count it as waiting', () => {
    const all = [d('a'), d('b', { held: true }), d('c', { answer: answered })];
    expect(deckOf(all, {}).map((x) => x.id)).toEqual(['a']);
    expect(deckOf(all, {}, { showAside: true }).map((x) => x.id)).toEqual(['a', 'b']);
    expect(asideLine(cardsAside(all, {}))).toBe('1 más espera a mañana por la mañana.');
    // With one the person left too, the line is true of both.
    expect(asideLine(cardsAside([...all, d('e')], { e: '2026-11-25T07:00:00Z' }))).toBe('2 más esperan a mañana por la mañana.');
    expect(waitingNow(all)).toBe(1);
  });

  it('names the main button after the agent\'s pick, and keeps rules off the swipe', () => {
    expect(pickLabel(d('a', { recommendation: ' Subir a 4,20 € ' }))).toBe('Subir a 4,20 €');
    expect(pickLabel(d('a'))).toBe('OK');
    expect(pickLabel(d('r', { kind: 'regla' }))).toBe('Firmar la regla');
    expect(canSwipe(d('a'))).toBe(true);
    expect(canSwipe(d('r', { kind: 'regla' }))).toBe(false);
    expect(canSwipe(d('x', { kind: 'accion', action: { id: 'x', threadId: 't' } }))).toBe(false); // it runs at once
  });

  const options = {
    options: [
      { id: 'lunes', text: 'El lunes', if: 'Más visitas.' },
      { id: 'viernes', text: 'El viernes' },
    ],
    recommendedOption: 'lunes',
  };

  it('offers each option, the pick marked, and names the pick after it', () => {
    const c = d('o', options);
    expect(choicesOf(c)).toEqual([
      { label: 'El lunes', answer: 'ok', option: 'lunes', pick: true, if: 'Más visitas.' },
      { label: 'El viernes', answer: 'no', option: 'viernes', pick: false },
    ]);
    expect(pickLabel(c)).toBe('El lunes');
    expect(answeredLabel(c, { answer: 'no', option: 'viernes' })).toBe('El viernes');
  });

  it('offers no and the pick for a yes-or-no card, and Sí when the stakes are high', () => {
    expect(choicesOf(d('a', { recommendation: 'Subir', ifYes: 'Más margen.' })).map((c) => [c.label, c.answer, c.if])).toEqual([
      ['No', 'no', undefined],
      ['Subir', 'ok', 'Más margen.'],
    ]);
    expect(choicesOf(d('a', { recommendation: 'Subir', highStakes: true })).map((c) => c.label)).toEqual(['No', 'Sí']);
    expect(canSwipe(d('a', { highStakes: true }))).toBe(false);
  });

  it('shows the agent row that asked, else what propone says', () => {
    expect(askerOf(d('a', { agent: { id: 'x', name: 'Pepa', ghost: 'redes' } }))).toEqual({ name: 'Pepa', ghost: 'redes', appearance: null });
    expect(askerOf(d('a', { agent: { id: 'x', name: 'Pepa', ghost: 'redes', appearance: { parts: { head: 'beret' } } } })).appearance).toEqual({ parts: { head: 'beret' } });
    expect(askerOf(d('a', { agent: { id: 'x', name: 'Pepa', ghost: 'nope' } })).ghost).toBe('base');
    expect(askerOf(d('a'))).toEqual({ name: 'Finanzas', ghost: 'finanzas', appearance: null });
  });
});

describe('swipeRight', () => {
  const opts = [
    { id: 'a', text: 'A' },
    { id: 'b', text: 'B' },
  ];
  it('gives what the pick’s button gives', () => {
    expect(swipeRight(d('x', { recommendation: 'Subir' }))).toMatchObject({ answer: 'ok', pick: true });
    expect(swipeRight(d('x', { options: opts, recommendedOption: 'b' }))).toMatchObject({ answer: 'ok', option: 'b' });
  });

  it('gives nothing where a swipe would answer what no button offers', () => {
    expect(canSwipe(d('x', { options: opts }))).toBe(false);
    expect(swipeRight(d('x', { options: opts }))).toBeNull();
    expect(swipeRight(d('r', { kind: 'regla' }))).toBeNull();
    expect(swipeRight(d('x', { highStakes: true }))).toBeNull();
  });
});

describe('withPassed', () => {
  it('sends the cards passed over to the end, in the order they were passed', () => {
    const cards = [d('a'), d('b'), d('c'), d('e')];
    expect(withPassed(cards, []).map((x) => x.id)).toEqual(['a', 'b', 'c', 'e']);
    expect(withPassed(cards, ['b', 'a']).map((x) => x.id)).toEqual(['c', 'e', 'b', 'a']);
  });

  it('ignores a passed card that has left the queue', () => {
    expect(withPassed([d('a'), d('b')], ['z', 'a']).map((x) => x.id)).toEqual(['b', 'a']);
  });
});

describe('answersOf', () => {
  const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, text: `Opción ${i}`, if: `Pasa ${i}` }));
  const said = (x: Decision) => answersOf(x).map((a) => [a.key, a.label, a.primary]);

  it('puts the pick of a yes or no first, in the agent’s words, each with what it does', () => {
    const a = answersOf(d('a', { recommendation: 'Subir a 4,20 €', ifYes: 'Más margen.', ifNo: 'Seguimos igual.' }));
    expect(a.map((x) => [x.key, x.label, x.if, x.primary])).toEqual([
      ['ok', 'Subir a 4,20 €', 'Más margen.', true],
      ['no', 'No', 'Seguimos igual.', false],
    ]);
  });

  it('says «Sí» when the agent named no pick', () => {
    expect(said(d('a'))).toEqual([['ok', 'Sí', true], ['no', 'No', false]]);
  });

  it('shows every option in the agent’s order, the pick marked', () => {
    expect(said(d('a', { options: opts(3), recommendedOption: 'o1' }))).toEqual([['o0', 'Opción 0', false], ['o1', 'Opción 1', true], ['o2', 'Opción 2', false]]);
    expect(answersOf(d('a', { options: opts(2), recommendedOption: 'o0' }))[1]).toMatchObject({ option: 'o1', answer: 'no', if: 'Pasa 1' });
  });

  it('gives no pick away on a high-stakes card', () => {
    expect(said(d('a', { recommendation: 'Subir', highStakes: true }))).toEqual([['ok', 'Sí', false], ['no', 'No', false]]);
    expect(said(d('a', { options: opts(2), recommendedOption: 'o1', highStakes: true })).map((x) => x[2])).toEqual([false, false]);
  });

  it('signs a rule, approves an action and adds a photo proposal', () => {
    expect(said(d('r', { kind: 'regla' }))).toEqual([['ok', 'Firmar la regla', true], ['no', 'No', false]]);
    expect(said(d('x', { kind: 'accion', recommendation: 'Aprobar', action: { id: 'x', threadId: 't' } }))).toEqual([['ok', 'Aprobar', true], ['no', 'No', false]]);
    const proposal = d('p', { recommendation: 'Añadir', proposal: { agentId: 'g', title: 'T', block: { kind: 'list', title: 'T', items: [] } } } as unknown as Partial<Decision>);
    expect(said(proposal)).toEqual([['ok', 'Añadir', true], ['no', 'Ahora no', false]]);
  });
});
