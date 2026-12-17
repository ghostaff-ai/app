import type { Agent } from '@ghostaff/shared';
import type { TeamCard } from '@/lib/team/card';
import {
  agentPerson,
  defaultTeamFilter,
  filterCards,
  filterCount,
  helpersOf,
  onlyMine,
  parseTeamFilter,
  possibleBosses,
  teamFilterFor,
  teamTree,
  toggleMine,
} from '@/lib/team/filters';

const agent = (id: string, over: Partial<Agent> = {}) =>
  ({ id, name: id, ghost: 'base', department: 'direccion', runner: 'chat', reportsTo: null, reportsToAgent: null, ...over }) as Agent;
const card = (a: Agent, over: Partial<TeamCard> = {}): TeamCard => ({
  agent: a,
  tag: null,
  unread: false,
  pinned: false,
  muted: false,
  hasThread: true,
  failed: false,
  question: null,
  news: { text: 'Hecho.', at: '2026-12-16T10:00:00Z' },
  goal: null,
  ...over,
});

const now = new Date('2026-12-17T12:00:00Z');
const direccion = agent('direccion', { reportsTo: 'jaime' });
const correo = agent('correo', { reportsToAgent: 'direccion' });
const finanzas = agent('finanzas', { reportsTo: 'alvaro', department: 'finanzas' });
const legal = agent('legal', { reportsToAgent: 'finanzas' });
const agents = [direccion, correo, finanzas, legal];
const byId = new Map(agents.map((a) => [a.id, a]));

describe('agentPerson', () => {
  it('climbs the chain to its person, as the database’s agent_person does', () => {
    expect(agentPerson(correo, byId)).toBe('jaime');
    expect(agentPerson(finanzas, byId)).toBe('alvaro');
  });

  it('stops at a boss the person can’t see, and on a loop', () => {
    expect(agentPerson(agent('x', { reportsToAgent: 'hidden' }), byId)).toBeNull();
    const a = agent('a', { reportsToAgent: 'b' });
    const b = agent('b', { reportsToAgent: 'a' });
    expect(agentPerson(a, new Map([['a', a], ['b', b]]))).toBeNull();
  });
});

describe('filterCards', () => {
  const cards = [
    card(direccion, { tag: { kind: 'waiting', count: 1 } }),
    card(finanzas, { tag: { kind: 'working' }, unread: true, failed: true }),
    card(agent('viejo', { reportsTo: 'alvaro', department: 'legal' }), { news: { text: 'Hace tiempo.', at: '2026-12-01T10:00:00Z' } }),
  ];
  const ids = (f: Parameters<typeof filterCards>[1]) => filterCards(cards, f, [...agents, cards[2]!.agent], now).map((c) => c.agent.id);

  it('shows only the person’s own agents by default, and everyone’s with no person chosen', () => {
    expect(ids(defaultTeamFilter('alvaro'))).toEqual(['finanzas', 'viejo']);
    expect(ids({ people: [], states: [], areas: [] })).toEqual(['direccion', 'finanzas', 'viejo']);
    expect(ids({ people: ['jaime'], states: [], areas: [] })).toEqual(['direccion']);
  });

  it('matches any state within the group, and all groups together', () => {
    expect(ids({ people: [], states: ['waiting', 'working'], areas: [] })).toEqual(['direccion', 'finanzas']);
    expect(ids({ people: [], states: ['unread'], areas: [] })).toEqual(['finanzas']);
    expect(ids({ people: [], states: ['failing'], areas: [] })).toEqual(['finanzas']);
    expect(ids({ people: [], states: ['quiet'], areas: [] })).toEqual(['viejo']);
    expect(ids({ people: ['alvaro'], states: ['quiet'], areas: ['finanzas'] })).toEqual([]);
    expect(ids({ people: [], states: [], areas: ['legal'] })).toEqual(['viejo']);
  });
});

describe('teamFilterFor', () => {
  const cards = [card(direccion), card(finanzas)];
  it('keeps what the person chose, else their own agents, else everyone’s when none is theirs', () => {
    const chosen = { people: [], states: ['quiet' as const], areas: [] };
    expect(teamFilterFor(chosen, 'alvaro', cards, agents)).toBe(chosen);
    expect(teamFilterFor(null, 'alvaro', cards, agents)).toEqual(defaultTeamFilter('alvaro'));
    expect(teamFilterFor(null, 'bea', cards, agents)).toEqual({ people: [], states: [], areas: [] });
  });
});

describe('the filter’s choices', () => {
  it('«Míos» toggles between one’s own and everyone’s, and the button counts what is on', () => {
    const f = defaultTeamFilter('alvaro');
    expect(onlyMine(f, 'alvaro')).toBe(true);
    expect(toggleMine(f, 'alvaro').people).toEqual([]);
    expect(toggleMine({ ...f, people: ['jaime'] }, 'alvaro').people).toEqual(['alvaro']);
    expect(filterCount({ people: ['alvaro'], states: ['waiting'], areas: ['legal'] })).toBe(3);
  });

  it('reads back only what still makes sense', () => {
    expect(parseTeamFilter('{"people":["a",3],"states":["waiting","nope"],"areas":["legal"]}')).toEqual({ people: ['a'], states: ['waiting'], areas: ['legal'] });
    expect(parseTeamFilter('not json')).toBeNull();
    expect(parseTeamFilter(null)).toBeNull();
  });
});

describe('helpers and bosses', () => {
  it('draws the team as a tree: each helper right under its boss, one level in', () => {
    const tree = teamTree([correo, direccion, legal, finanzas, agent('suelto', { reportsToAgent: 'hidden' })]);
    expect(tree.map((t) => [t.agent.id, t.depth])).toEqual([
      ['direccion', 0],
      ['correo', 1],
      ['finanzas', 0],
      ['legal', 1],
      ['suelto', 0],
    ]);
  });

  it('lists the agents straight under one', () => {
    expect(helpersOf('direccion', agents).map((a) => a.id)).toEqual(['correo']);
  });

  it('offers as boss any agent but itself, its helpers below it and a job agent', () => {
    const job = agent('releaser', { runner: 'ordago_job' });
    expect(possibleBosses(finanzas, [...agents, job]).map((a) => a.id)).toEqual(['direccion', 'correo']);
  });
});
