import type { Agent, Department } from '@ghostaff/shared';
import type { TeamCard } from '@/lib/team/card';

// Equipo's filters (agents-under-agents.md, decisions 8 and 9): whose agents, how they are, which area. Pure, so
// the tests read it. Helpers (an agent answering to another agent) are never cards: they are on their boss's sheet.

/** How long an agent has had nothing to say before it is «Sin nada esta semana». */
const QUIET_DAYS = 7;
/** A chain longer than this is a loop the database refuses; it stops there rather than spin. */
const MAX_CHAIN = 20;

export type TeamState = 'waiting' | 'working' | 'unread' | 'failing' | 'quiet';

export const TEAM_STATES: readonly { key: TeamState; label: string }[] = [
  { key: 'waiting', label: 'Te esperan' },
  { key: 'working', label: 'Trabajando' },
  { key: 'unread', label: 'Con novedades' },
  { key: 'failing', label: 'Con fallos' },
  { key: 'quiet', label: 'Sin nada esta semana' },
];

/**
 * What the person filters Equipo by. Within a group any choice matches; across groups all must. An empty group
 * filters nothing: `people: []` is everyone's agents.
 */
export interface TeamFilter {
  /** Whose agents: the members at the top of each agent's chain. */
  people: string[];
  states: TeamState[];
  areas: Department[];
}

/** The filter of someone who never chose one: their own agents. */
export const defaultTeamFilter = (me: string): TeamFilter => ({ people: [me], states: [], areas: [] });

/**
 * The filter Equipo uses: what the person chose, else their own agents, or everyone's when none of the team is
 * theirs (a member who answers for no agent would otherwise open on an empty screen).
 */
export function teamFilterFor(stored: TeamFilter | null, me: string, cards: readonly TeamCard[], agents: readonly Agent[]): TeamFilter {
  if (stored) return stored;
  const byId = new Map(agents.map((a) => [a.id, a]));
  return cards.some((c) => agentPerson(c.agent, byId) === me) ? defaultTeamFilter(me) : { people: [], states: [], areas: [] };
}

/** Whether the filter shows only the person's own agents, whatever else is on: what «Míos» says. */
export const onlyMine = (f: TeamFilter, me: string) => f.people.length === 1 && f.people[0] === me;

/** How many choices are on, for the filter button. */
export const filterCount = (f: TeamFilter) => f.people.length + f.states.length + f.areas.length;

/** A choice switched on or off in a group. */
export function toggled<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** «Míos» from the row: one tap shows everyone's, another only one's own. */
export const toggleMine = (f: TeamFilter, me: string): TeamFilter => ({ ...f, people: onlyMine(f, me) ? [] : [me] });

/** A filter read back from storage, keeping only what still makes sense; null when it isn't one. */
export function parseTeamFilter(raw: string | null): TeamFilter | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof TeamFilter, unknown>>;
    const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
    const states = new Set<string>(TEAM_STATES.map((s) => s.key));
    return {
      people: strings(v.people),
      states: strings(v.states).filter((s): s is TeamState => states.has(s)),
      areas: strings(v.areas) as Department[],
    };
  } catch {
    return null;
  }
}

/**
 * The agent whose card speaks for this one: itself, or, for a helper, the highest boss in its chain the person
 * can see. A helper whose boss is hidden from the person stands on its own, so nothing they may see is lost.
 */
export function cardOwner(agent: Agent, byId: ReadonlyMap<string, Agent>): Agent {
  let current = agent;
  const seen = new Set([agent.id]);
  for (let i = 0; i < MAX_CHAIN && current.reportsToAgent; i++) {
    const boss = byId.get(current.reportsToAgent);
    if (!boss || seen.has(boss.id)) break;
    seen.add(boss.id);
    current = boss;
  }
  return current;
}

/**
 * The person at the top of the agent's chain (the database's agent_person): null when it answers to nobody, undefined
 * when the person can't see that far (a boss hidden from them, whose own person isn't in what they read).
 */
export function agentPerson(agent: Agent, byId: ReadonlyMap<string, Agent>): string | null | undefined {
  const top = cardOwner(agent, byId);
  return top.reportsToAgent ? undefined : top.reportsTo;
}

/**
 * The team as a tree, for the desktop's sidebar: each agent that stands on its own, in the order given, with its
 * helpers right under it, one level further in. A helper whose boss the person can't see stands on its own.
 */
export function teamTree(agents: readonly Agent[]): { agent: Agent; depth: number }[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const out: { agent: Agent; depth: number }[] = [];
  const placed = new Set<string>();
  const walk = (a: Agent, depth: number) => {
    if (placed.has(a.id) || depth > MAX_CHAIN) return;
    placed.add(a.id);
    out.push({ agent: a, depth });
    for (const h of helpersOf(a.id, agents)) walk(h, depth + 1);
  };
  for (const a of agents) if (!a.reportsToAgent || !byId.has(a.reportsToAgent)) walk(a, 0);
  // What a loop left out still shows, at the top.
  for (const a of agents) walk(a, 0);
  return out;
}

/**
 * A saved filter without the people and areas gone since it was saved (someone who left, the last agent of an area),
 * which could otherwise hide everyone with nothing left on screen to undo it. `people` is null while the members
 * aren't read: none is dropped then. The person's own id always stays.
 */
export function prunedFilter(f: TeamFilter, me: string, people: readonly string[] | null, areas: readonly Department[]): TeamFilter {
  return {
    people: people ? f.people.filter((p) => p === me || people.includes(p)) : f.people,
    states: f.states,
    areas: f.areas.filter((a) => areas.includes(a)),
  };
}

/** The agents straight under this one. */
export const helpersOf = (agentId: string, agents: readonly Agent[]) => agents.filter((a) => a.reportsToAgent === agentId);

/**
 * The agents this one may answer to: any other of the organisation that can take a turn in a chat (not a job
 * agent) and isn't under it already, which would make a loop; none for the main agent. The database refuses the
 * rest (a boss whose person can't talk in the helper's chat) and the screen says so.
 */
export function possibleBosses(agent: Agent, agents: readonly Agent[]): Agent[] {
  // The main agent answers to a person, always (agents_chain_guard).
  if (agent.isMain) return [];
  const byId = new Map(agents.map((a) => [a.id, a]));
  const under = (candidate: Agent) => {
    let current: Agent | undefined = candidate;
    for (let i = 0; i < MAX_CHAIN && current; i++) {
      if (current.id === agent.id) return true;
      current = current.reportsToAgent ? byId.get(current.reportsToAgent) : undefined;
    }
    return false;
  };
  return agents.filter((a) => a.runner !== 'ordago_job' && !under(a));
}

function inState(card: TeamCard, state: TeamState, now: Date): boolean {
  switch (state) {
    case 'waiting':
      return card.tag?.kind === 'waiting';
    case 'working':
      return card.tag?.kind === 'working';
    case 'unread':
      return card.unread;
    case 'failing':
      return card.failed;
    case 'quiet':
      return !card.question && (!card.news || now.getTime() - Date.parse(card.news.at) > QUIET_DAYS * 86_400_000);
  }
}

/** The cards the filter lets through, in the order they came. */
export function filterCards(cards: readonly TeamCard[], filter: TeamFilter, agents: readonly Agent[], now = new Date()): TeamCard[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  return cards.filter((card) => {
    if (filter.people.length) {
      const person = agentPerson(card.agent, byId);
      // Whose it is can't be known from here: it passes, rather than vanish from someone whose it may be.
      if (person !== undefined && (!person || !filter.people.includes(person))) return false;
    }
    if (filter.states.length && !filter.states.some((s) => inState(card, s, now))) return false;
    if (filter.areas.length && !filter.areas.includes(card.agent.department)) return false;
    return true;
  });
}
