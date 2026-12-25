import type { Decision } from '@ghostaff/shared';
import { answeredLabel, asideLine, barOf, canSwipe, cardsAside, choicesOf, deckOf, pickLabel, swipeRight, tomorrowMorning, waitingNow, withPassed } from '@/lib/deck';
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
    const bar = barOf(todo);
    expect(bar.left).toBeNull();
    expect(bar.right).toMatchObject({ key: 'ok', label: 'Hecho', primary: true });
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

describe('barOf', () => {
  const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, text: `Opción ${i}` }));
  const keys = (b: ReturnType<typeof barOf>) => [b.left?.key ?? null, b.right.key, b.right.primary, b.sheet.map((c) => c.option ?? c.answer)];

  it('puts «No» on the left and «Sí», the pick, on the right of a yes or no', () => {
    const b = barOf(d('a', { recommendation: 'Subir a 4,20 €' }));
    expect(keys(b)).toEqual(['no', 'ok', true, []]);
    expect(b.right.label).toBe('Sí');
    expect(b.right.accessibilityLabel).toBe('Sí: Subir a 4,20 €');
    expect(barOf(d('a')).right.accessibilityLabel).toBe('Sí');
  });

  it('marks no button as the pick on a high-stakes card', () => {
    expect(keys(barOf(d('a', { recommendation: 'Subir', highStakes: true })))).toEqual(['no', 'ok', false, []]);
    expect(keys(barOf(d('a', { options: opts(2), recommendedOption: 'o1', highStakes: true })))).toEqual(['o0', 'o1', false, []]);
    expect(keys(barOf(d('a', { options: opts(3), recommendedOption: 'o1', highStakes: true })))).toEqual([null, 'choose', false, ['o0', 'o1', 'o2']]);
  });

  it('keeps three buttons with three options or more: the pick, «Otra» with the rest, and write', () => {
    const b = barOf(d('a', { options: opts(4), recommendedOption: 'o2' }));
    expect(keys(b)).toEqual(['other', 'o2', true, ['o0', 'o1', 'o3']]);
    expect(b.left?.label).toBe('Otra');
    expect(b.right.label).toBe('Opción 2');
  });

  it('shows both of two options, the pick on the right', () => {
    expect(keys(barOf(d('a', { options: opts(2), recommendedOption: 'o0' })))).toEqual(['o1', 'o0', true, []]);
  });

  it('signs a rule, approves an action and adds a photo proposal', () => {
    const rule = barOf(d('r', { kind: 'regla' }));
    expect([rule.left?.label, rule.right.label, rule.right.key]).toEqual(['No', 'Firmar', 'ok']);
    const action = barOf(d('x', { kind: 'accion', action: { id: 'x', threadId: 't' } }));
    expect([action.left?.label, action.right.label]).toEqual(['No', 'Aprobar']);
    const proposal = barOf(d('p', { proposal: { agentId: 'g', title: 'T', block: { kind: 'list', title: 'T', items: [] } } } as unknown as Partial<Decision>));
    expect([proposal.left?.label, proposal.right.label]).toEqual(['Ahora no', 'Añadir']);
  });
});
