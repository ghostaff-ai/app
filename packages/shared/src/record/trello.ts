import { PLAN_LIMITS, type PlanState } from '../plan';
import { isMap } from './fields';
import { madridMinute } from './porDecidir';

// A Trello board's JSON export (Menú › Imprimir, exportar y compartir › Exportar como JSON) read into
// the plan's proposals (docs/plans/ongoing/roadmap.md, decision 4 on the open questions): Trello comes in
// once, so Ghostaff starts with the board's real roadmap. Open cards in open lists only; the list's
// name gives the state. Pure, no I/O: the engine writes what this returns.

/** A card, as a proposal for the plan. */
export interface TrelloCard {
  /** The card's id: what keeps a second import from bringing it again. */
  card: string;
  title: string;
  state: PlanState;
  /** The card's due date, a Madrid day. */
  due: string | null;
  notes: string | null;
  /** The name of the card's first member, for the engine to match with a member's. */
  person: string | null;
  /** The day of its last activity, for a card already done. */
  lastActivity: string | null;
}

export interface TrelloBoard {
  name: string | null;
  /** In the board's order: by list, then by card. */
  cards: TrelloCard[];
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const DONE = /\b(hech[oa]s?|done|terminad[oa]s?|acabad[oa]s?|completad[oa]s?|finalizad[oa]s?|cerrad[oa]s?)\b/;
const DOING = /\b(en curso|haciendo|doing|en marcha|en progreso|in progress|wip|trabajando)\b/;

/** What a list's name says of its cards: done, doing, or to do. */
export function trelloListState(name: string): PlanState {
  const n = fold(name);
  if (DONE.test(n)) return 'done';
  if (DOING.test(n)) return 'doing';
  return 'todo';
}

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const pos = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/** An instant Trello wrote, as a Madrid day; null when it isn't one. */
function madridDay(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const at = new Date(s);
  return Number.isNaN(at.getTime()) ? null : madridMinute(at).slice(0, 10);
}

/** Reads a board's export. Throws, saying why, when it isn't one. */
export function readTrelloExport(json: unknown): TrelloBoard {
  if (!isMap(json) || !Array.isArray(json.lists) || !Array.isArray(json.cards)) {
    throw new Error('no es la exportación JSON de un tablero de Trello (Menú › Imprimir, exportar y compartir › Exportar como JSON)');
  }
  const lists = new Map<string, { state: PlanState; pos: number }>();
  for (const l of json.lists) {
    if (!isMap(l) || typeof l.id !== 'string' || l.closed === true) continue;
    lists.set(l.id, { state: trelloListState(str(l.name) ?? ''), pos: pos(l.pos) });
  }
  const members = new Map<string, string>();
  for (const m of Array.isArray(json.members) ? json.members : []) {
    if (isMap(m) && typeof m.id === 'string' && typeof m.fullName === 'string' && m.fullName.trim()) members.set(m.id, m.fullName.trim());
  }
  const cards: Array<TrelloCard & { order: [number, number] }> = [];
  for (const c of json.cards) {
    if (!isMap(c) || c.closed === true || typeof c.id !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(c.id)) continue;
    const list = typeof c.idList === 'string' ? lists.get(c.idList) : undefined;
    if (!list) continue; // in an archived list, or in none
    const title = (str(c.name) ?? '').replace(/\s+/g, ' ').trim();
    if (!title) continue;
    const desc = (str(c.desc) ?? '').trim();
    const firstMember = Array.isArray(c.idMembers) ? c.idMembers.find((id): id is string => typeof id === 'string' && members.has(id)) : undefined;
    cards.push({
      card: c.id,
      title: clip(title, PLAN_LIMITS.taskTitle),
      state: list.state,
      due: madridDay(c.due),
      notes: desc ? clip(desc, PLAN_LIMITS.notes) : null,
      person: firstMember ? clip(members.get(firstMember)!, PLAN_LIMITS.name) : null,
      lastActivity: madridDay(c.dateLastActivity),
      order: [list.pos, pos(c.pos)],
    });
  }
  cards.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]);
  const name = str(json.name)?.trim();
  return { name: name || null, cards: cards.map(({ order: _, ...card }) => card) };
}
