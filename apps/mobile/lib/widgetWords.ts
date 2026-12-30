import type { ListItem } from '@ghostaff/shared';
import { shortDate, todayIso } from '@/lib/format';

// The words and the order of what a widget tells beyond its numbers (widget-content.md): when its agent last worked
// and next will, when something is due, and a list sorted by what matters first. Pure.

const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;
const p = (n: number) => String(n).padStart(2, '0');
const clock = (at: Date) => `${p(at.getHours())}:${p(at.getMinutes())}`;
const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** A day near today by its name («hoy», «mañana», «vie 2»), any other by its date («28 dic»). */
function dayWords(iso: string, today: string): string {
  const days = dayNumber(iso) - dayNumber(today);
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  if (days === -1) return 'ayer';
  if (days > 1 && days < 7) return `${WEEKDAYS[new Date(dayNumber(iso) * 86_400_000).getUTCDay()]} ${Number(iso.slice(8, 10))}`;
  return shortDate(iso);
}

/** An instant as a widget says it, on the phone's clock: «hoy 07:42», «ayer 19:05», «mañana 07:30», «28 dic 07:30». */
export function whenLabel(at: Date, now: Date = new Date()): string {
  return `${dayWords(todayIso(at), todayIso(now))} ${clock(at)}`;
}

/** How long a run took: «<1 min», «4 min», «1 h 12 min». Null when it can't be said (no end, or an end before its start). */
export function durationLabel(startedAt: string, finishedAt: string | null): string | null {
  if (!finishedAt) return null;
  const ms = Date.parse(finishedAt) - Date.parse(startedAt);
  if (!(ms >= 0)) return null;
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return '<1 min';
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.floor(minutes / 60)} h`;
}

/** When an item is due, short enough for a chip, and whether its day has passed. */
export function dueChip(due: string, today = todayIso()): { text: string; late: boolean } {
  const late = dayNumber(due) < dayNumber(today);
  return {
    text: late ? `vencida ${shortDate(due)}` : dayWords(due, today),
    late,
  };
}

/** A list as a widget tells it: how much is done, what waits for a person, and what is left, the most pressing first. */
export interface ListTold {
  done: number;
  total: number;
  /** What waits for a person, in the agent's order. */
  waiting: ListItem[];
  /** What is left and waits for no one: what failed, then by the day it is due (those with none last), in the agent's order otherwise. */
  open: ListItem[];
}

export function tellList(items: ListItem[]): ListTold {
  const rank = (it: ListItem) => (it.state === 'failed' ? -1 : it.due ? dayNumber(it.due) : Number.POSITIVE_INFINITY);
  const open = items
    .map((it, i) => ({ it, i }))
    .filter(({ it }) => it.state !== 'done' && it.state !== 'waiting')
    .sort((a, b) => rank(a.it) - rank(b.it) || a.i - b.i)
    .map(({ it }) => it);
  return {
    done: items.filter((it) => it.state === 'done').length,
    total: items.length,
    waiting: items.filter((it) => it.state === 'waiting'),
    open,
  };
}
