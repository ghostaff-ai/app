// What the personal-finance providers' tools share (docs/plans/ongoing/personal-finance.md): the cache that keeps
// what they read in this engine process, how they write money and dates, and how a long read is fitted into what the
// model reads back without losing its totals and notes. Each provider is its own file (banks.ts, myInvestorTools.ts).

import { clip, TOOL_OUTPUT_LIMIT } from './tools';

/** What the tools read, in this engine process, each entry until its own time. */
export class FinanceCache {
  private readonly entries = new Map<string, { until: number; value: unknown }>();

  get<T>(key: string, now: number): T | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (e.until <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return e.value as T;
  }

  set(key: string, value: unknown, until: number, now: number): void {
    if (this.entries.size > 5000) for (const [k, e] of this.entries) if (e.until <= now) this.entries.delete(k);
    this.entries.set(key, { until, value });
  }

  forget(prefix: string): void {
    for (const k of this.entries.keys()) if (k.startsWith(prefix)) this.entries.delete(k);
  }
}

/**
 * `head` and `tail` whole (a read's totals and its notes: an account that could not be read, a consent gone), and as
 * many `body` lines between them as fit in what the model reads back, with `leftOut` saying how many did not.
 */
export function fitted(head: string[], body: string[], tail: string[], leftOut: (n: number) => string): string {
  const whole = [...head, ...body, ...tail].join('\n');
  if (whole.length <= TOOL_OUTPUT_LIMIT) return whole;
  let used = [...head, ...tail].join('\n').length + leftOut(body.length).length + 2;
  const kept: string[] = [];
  for (const line of body) {
    if (used + line.length + 1 > TOOL_OUTPUT_LIMIT) break;
    kept.push(line);
    used += line.length + 1;
  }
  // Only notes too long on their own could still pass the limit: clip() is the last guard.
  return clip([...head, ...kept, leftOut(body.length - kept.length), ...tail].join('\n'));
}

/** A provider's clock: its deps' `now` (tests fix it), else the real one. */
export const clockOf = (deps: { now?: () => Date }) => deps.now ?? (() => new Date());

export const cents = (n: number) => Math.round(n * 100);

/** «1234,56 EUR», «-3,00 USD»; `signed` puts a «+» before what is above zero. Never adds up two currencies. */
export const money = (c: number, currency: string, signed = false) =>
  `${signed && c > 0 ? '+' : c < 0 ? '-' : ''}${(Math.abs(c) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `s` is a real day, YYYY-MM-DD. */
export const validDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Today in Madrid, YYYY-MM-DD. */
export const madridDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Madrid' }).format(d);

/** «12 de marzo», in Madrid, for a moment (ISO) or a day (YYYY-MM-DD: its midnight UTC is that same day in Madrid). */
export const dayOf = (iso: string) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }).format(new Date(iso));

/** How far back a provider's movements are read: a broad call must not spend a bank's few daily reads on years nobody asked for. */
export const MAX_MONTHS_BACK = 24;

/** The day `months` months before `day` (YYYY-MM-DD). */
export const monthsBack = (day: string, months: number) => {
  const [y, m, d] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))];
  return new Date(Date.UTC(y, m - 1 - months, d)).toISOString().slice(0, 10);
};

/** Something in a movement's text that looks like an IBAN, cut to its last four. */
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){10,30}\b/g;
export const maskIbans = (s: string) => s.replace(IBAN, (m) => `···${m.replace(/ /g, '').slice(-4)}`);
