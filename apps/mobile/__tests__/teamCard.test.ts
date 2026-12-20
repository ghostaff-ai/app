import type { Agent, AgentPhoto, AgentRun, ChatThread, Decision, FigureBlock, GoalBlock } from '@ghostaff/shared';
import { agoLabel, cardGoal, goalProgress, lastNews, teamCards } from '@/lib/team/card';

const figure = (title: string): FigureBlock => ({ kind: 'figure', title, value: 1, unit: null, change: null, period: null });
const goal: GoalBlock = { kind: 'goal', title: 'Ventas', unit: '€', base: 0, from: '2026-12-01', target: 100, by: '2026-12-11', points: [['2026-12-06', 60]] };
const photo = (blocks: AgentPhoto['blocks']): AgentPhoto => ({ agentId: 'a', blocks, proposal: null, archived: [], skipped: [], updatedAt: '2026-12-09T00:00:00Z', error: null, settings: { order: [], widgets: [] } }) as AgentPhoto;

describe('cardGoal', () => {
  it('takes the photo’s first goal, wherever it is, and nothing else', () => {
    expect(cardGoal(photo([figure('Caja'), goal]))).toBe(goal);
    expect(cardGoal(photo([figure('Caja')]))).toBeNull();
    expect(cardGoal(undefined)).toBeNull();
  });
});

describe('goalProgress', () => {
  it('says how far the goal got and where its path is today', () => {
    expect(goalProgress(goal, new Date('2026-12-06T12:00:00'))).toEqual({ done: 0.6, due: 0.5 });
  });

  it('works for a goal that goes down, and keeps both inside the bar', () => {
    const down: GoalBlock = { ...goal, base: 100, target: 0, points: [['2026-12-06', 120]] };
    expect(goalProgress(down, new Date('2026-12-20T12:00:00'))).toEqual({ done: 0, due: 1 });
  });
});

describe('agoLabel', () => {
  const now = new Date('2026-12-09T15:00:00');
  it('says how long ago, short', () => {
    expect(agoLabel(new Date('2026-12-09T14:59:40').toISOString(), now)).toBe('ahora');
    expect(agoLabel(new Date('2026-12-09T14:55:00').toISOString(), now)).toBe('hace 5 min');
    expect(agoLabel(new Date('2026-12-09T12:30:00').toISOString(), now)).toBe('hace 2 h');
    expect(agoLabel(new Date('2026-12-08T23:00:00').toISOString(), now)).toBe('ayer');
    expect(agoLabel(new Date('2026-12-06T10:00:00').toISOString(), now)).toBe('hace 3 días');
    expect(agoLabel(new Date('2026-11-20T10:00:00').toISOString(), now)).toBe('20 nov');
  });
});

const run = (agentId: string, at: string, over: Partial<AgentRun> = {}) =>
  ({ id: `r-${agentId}`, agentId, summary: '**Cuadró** el banco de noviembre.\n\nDetalle', headline: null, startedAt: at, finishedAt: at, ...over }) as AgentRun;
const chat = (agentId: string, at: string, over: Partial<ChatThread> = {}) =>
  ({ id: `t-${agentId}`, agentId, lastText: 'Hoy la cierro yo, sin falta.', lastAuthor: 'Bea', lastMessageAt: at, unread: false, ...over }) as ChatThread;

describe('lastNews', () => {
  const ten = '2026-12-09T10:00:00Z';

  it('takes what came last, the run or the chat, signed when a person said it', () => {
    expect(lastNews('Finanzas', run('a', ten), chat('a', '2026-12-09T09:30:00Z'))).toEqual({ text: 'Cuadró el banco de noviembre.', at: ten });
    expect(lastNews('Finanzas', run('a', ten), chat('a', '2026-12-09T11:00:00Z'))).toEqual({ text: 'Bea: Hoy la cierro yo, sin falta.', at: '2026-12-09T11:00:00Z' });
  });

  it('prefers the headline the agent wrote, also once the run’s words are in the chat', () => {
    const r = run('a', ten, { headline: 'Noviembre cuadra al céntimo.' });
    const posted = chat('a', '2026-12-09T10:00:03Z', { lastAuthor: 'Finanzas', lastText: `${r.summary}\n\nTe he dejado una decisión en Hoy:` });
    expect(lastNews('Finanzas', r, posted)).toEqual({ text: 'Noviembre cuadra al céntimo.', at: ten });
    // Something else the agent said later is newer news.
    expect(lastNews('Finanzas', r, { ...posted, lastText: 'La factura de bunq ya está archivada.' })?.text).toBe('La factura de bunq ya está archivada.');
  });

  it('takes whichever there is, and never «SIN NOVEDAD»', () => {
    expect(lastNews('Finanzas', undefined, chat('a', ten))?.text).toBe('Bea: Hoy la cierro yo, sin falta.');
    expect(lastNews('Finanzas', run('a', ten), null)?.text).toBe('Cuadró el banco de noviembre.');
    expect(lastNews('Finanzas', undefined, chat('a', ten, { lastAuthor: 'Finanzas', lastText: 'SIN NOVEDAD' }))).toBeNull();
    expect(lastNews('Finanzas', undefined, null)).toBeNull();
  });
});

describe('teamCards', () => {
  const agent = (id: string, isMain = false) => ({ id, name: id, ghost: 'base', isMain }) as Agent;
  const team = {
    agents: [agent('main', true), agent('viejo'), agent('callado'), agent('ayer'), agent('hoy')],
    threads: [chat('viejo', '2026-12-01T10:00:00Z'), chat('hoy', '2026-12-09T12:00:00Z', { unread: true })],
    decisions: [] as Decision[],
    working: new Set<string>(),
    photos: new Map<string, AgentPhoto>(),
    runs: new Map([['ayer', run('ayer', '2026-12-08T10:00:00Z')]]),
  };
  const order = (over: Partial<typeof team> = {}) => teamCards({ ...team, ...over }).map((c) => c.agent.id);

  it('puts the latest thing that happened on top and those with nothing to tell last, the main agent too', () => {
    expect(order()).toEqual(['hoy', 'ayer', 'viejo', 'main', 'callado']);
  });

  it('puts whoever is at work before everyone', () => {
    expect(order({ working: new Set(['callado']) })[0]).toBe('callado');
  });

  it('shows an agent’s open question in place of its news, dated when it asked', () => {
    const ask = { id: 'd', answer: null, createdOn: '2026-12-09', question: '¿Cambio el **título**?', agent: { id: 'viejo' } } as Decision;
    const cards = teamCards({ ...team, decisions: [{ ...ask, id: 'x', answer: {} } as Decision, ask] });
    const asked = cards.find((c) => c.agent.id === 'viejo')!;
    expect(asked).toMatchObject({ question: '¿Cambio el título?', tag: { kind: 'waiting', count: 1 } });
    expect(cards.map((c) => c.agent.id)).toEqual(['hoy', 'viejo', 'ayer', 'main', 'callado']);
    expect(cards.map((c) => c.unread)).toEqual([true, false, false, false, false]);
  });

  it('puts the chats the person pinned on top, in the order pinned, even before whoever is at work (chat-like-whatsapp.md)', () => {
    const marks = [
      { agentId: 'callado', pinnedAt: '2026-12-12T09:00:00Z', unread: true, muted: null },
      { agentId: 'viejo', pinnedAt: '2026-12-12T08:00:00Z', unread: false, muted: 'always' as const },
    ];
    const cards = teamCards({ ...team, working: new Set(['ayer']), marks });
    expect(cards.map((c) => c.agent.id)).toEqual(['viejo', 'callado', 'ayer', 'hoy', 'main']);
    expect(cards.find((c) => c.agent.id === 'viejo')).toMatchObject({ pinned: true, muted: true, unread: false, hasThread: true });
    // Marked «no leído», with no thread to open: unread all the same, but nothing to clear it with.
    expect(cards.find((c) => c.agent.id === 'callado')).toMatchObject({ pinned: true, muted: false, unread: true, hasThread: false });
  });

  it('gives a helper no card, and puts what it waits for on its boss’s card (agents-under-agents.md, decision 9)', () => {
    const helper = { ...agent('correo'), reportsToAgent: 'main' } as Agent;
    const ask = { id: 'd', answer: null, createdOn: '2026-12-10', question: '¿Contesto a la federación?', agent: { id: 'correo' } } as Decision;
    const cards = teamCards({ ...team, agents: [...team.agents, helper], decisions: [ask] });
    expect(cards.map((c) => c.agent.id)).not.toContain('correo');
    expect(cards[0]).toMatchObject({ agent: { id: 'main' }, question: 'correo te espera: ¿Contesto a la federación?', tag: { kind: 'waiting', count: 1 } });
  });

  it('keeps a helper’s card when its boss is hidden from the person, and says a failed last run', () => {
    const helper = { ...agent('correo'), reportsToAgent: 'not-visible' } as Agent;
    const cards = teamCards({ ...team, agents: [...team.agents, helper], runs: new Map([['correo', run('correo', '2026-12-08T10:00:00Z', { state: 'failed' })]]) });
    expect(cards.find((c) => c.agent.id === 'correo')).toMatchObject({ failed: true });
  });
});
