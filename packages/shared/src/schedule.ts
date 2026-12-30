// An agent's own timetable (agents.schedule): a cron line, Madrid time (AGENT_SCHEDULE_TIMEZONE). Its
// definition gives the first one; then a person or Dirección changes it with set_agent_schedule, from
// fields (ScheduleWhen), never a typed cron (agent-sheet.md, slice 2). The database builds the line from
// the fields (public.schedule_cron, 20261213100000_agent_schedule.sql) exactly as scheduleCron does here;
// scheduleWhen reads a line back into fields for the editor, and describeSchedule turns a line into the
// words its sheet shows («Martes y viernes, 8:30»). A line it cannot say plainly is null, and the screen
// says only that it has its own timetable. Routines, which people make, are fields and have describeWhen.

import { ALL_WEEKDAYS, clock, DAY_NAMES, DEFAULT_TIMEZONE, describeWhen, type Weekday } from './routines';

/** Routines' two shapes, plus several times a day: every N hours between two hours, on some weekdays. */
export const SCHEDULE_KINDS = ['days', 'monthly', 'hours'] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

/** An agent's own timetable as fields. `hour` and `minute` are its (first) time; Madrid time. */
export interface ScheduleWhen {
  kind: ScheduleKind;
  /** For `days` and `hours`: ISO weekdays, 1 Monday … 7 Sunday. */
  weekdays: Weekday[];
  /** For `monthly`: 1 to 28. */
  monthDay: number | null;
  hour: number;
  minute: number;
  /** For `hours`: every this many hours (1 to 12), from `hour` to `untilHour`. */
  everyHours: number | null;
  /** For `hours`: the last hour it may start, later than `hour`. */
  untilHour: number | null;
}

const int = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Why a timetable is not valid, in words a person reads; null when it is. */
export function invalidSchedule(w: ScheduleWhen): string | null {
  if (!SCHEDULE_KINDS.includes(w.kind)) return 'Elige cada cuánto.';
  if (!int(w.hour, 0, 23)) return 'La hora tiene que estar entre 0 y 23.';
  if (!int(w.minute, 0, 59)) return 'Los minutos tienen que estar entre 0 y 59.';
  if (w.kind !== 'monthly') {
    if (w.weekdays.length === 0) return 'Elige al menos un día.';
    if (w.weekdays.some((d) => !ALL_WEEKDAYS.includes(d))) return 'Los días van del lunes (1) al domingo (7).';
  }
  if (w.kind === 'monthly' && !int(w.monthDay, 1, 28)) return 'El día del mes tiene que estar entre 1 y 28.';
  if (w.kind === 'hours') {
    if (!int(w.everyHours, 1, 12)) return 'Cada cuántas horas: de 1 a 12.';
    if (!int(w.untilHour, 0, 23) || (w.untilHour as number) <= w.hour) return 'La hora de acabar tiene que ser después de la de empezar.';
    if ((w.untilHour as number) - w.hour < (w.everyHours as number)) return 'Entre las dos horas no cabe una segunda vez: acorta cada cuántas horas.';
  }
  return null;
}

/** The hours a `hours` timetable starts at: `hour`, then every `everyHours`, up to `untilHour`. */
function hoursOf(w: ScheduleWhen): number[] {
  const out: number[] = [];
  for (let h = w.hour; h <= (w.untilHour ?? w.hour); h += w.everyHours ?? 24) out.push(h);
  return out;
}

/** How many times a week a timetable starts (a monthly one: 0), for the warning that each run spends the subscription. */
export function startsPerWeek(w: ScheduleWhen): number {
  if (w.kind === 'monthly') return 0;
  return (w.kind === 'hours' ? hoursOf(w).length : 1) * new Set(w.weekdays).size;
}

const sortedDays = (days: readonly Weekday[]): Weekday[] => [...new Set(days)].sort((a, b) => a - b) as Weekday[];

/**
 * The cron line of a timetable, as public.schedule_cron builds it: weekdays as a list (Sunday 0), or `*`
 * for all seven; every N hours as `first-last/N` with `last` the last hour it really starts. Throws on
 * fields invalidSchedule refuses.
 */
export function scheduleCron(w: ScheduleWhen): string {
  const why = invalidSchedule(w);
  if (why) throw new Error(why);
  if (w.kind === 'monthly') return `${w.minute} ${w.hour} ${w.monthDay} * *`;
  const days = sortedDays(w.weekdays);
  const dow = days.length === 7 ? '*' : days.map((d) => (d === 7 ? 0 : d)).sort((a, b) => a - b).join(',');
  if (w.kind === 'days') return `${w.minute} ${w.hour} * * ${dow}`;
  const hours = hoursOf(w);
  const last = hours[hours.length - 1]!;
  return `${w.minute} ${w.hour}-${last}${w.everyHours === 1 ? '' : `/${w.everyHours}`} * * ${dow}`;
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** The values a cron field lists, or null for `*` or a shape this does not read (a step on `*`, names). */
function values(field: string, min: number, max: number): number[] | null {
  if (field === '*') return null;
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const m = /^(\d+)(?:-(\d+)(?:\/(\d+))?)?$/.exec(part);
    if (!m) throw new Error('unreadable');
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    const step = m[3] === undefined ? 1 : Number(m[3]);
    if (from < min || to > max || from > to || step < 1) throw new Error('unreadable');
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return [...out].sort((a, b) => a - b);
}

function joinEs(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} y ${words[words.length - 1]}`;
}

const capital = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/**
 * A cron line as fields, when it is one of the shapes the editor offers: one minute; one hour on some
 * weekdays (`days`), one day of the month up to the 28th (`monthly`), or two hours or more evenly apart
 * on some weekdays (`hours`). Null for any other line (every hour, a yearly date, a day past the 28th).
 */
export function scheduleWhen(cron: string | null): ScheduleWhen | null {
  if (!cron) return null;
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return null;
  try {
    const minutes = values(f[0]!, 0, 59);
    const hours = values(f[1]!, 0, 23);
    const monthDays = values(f[2]!, 1, 31);
    if (values(f[3]!, 1, 12)) return null;
    const rawDays = values(f[4]!, 0, 7);
    const weekdays = rawDays ? sortedDays(rawDays.map((d) => (d === 0 ? 7 : d)) as Weekday[]) : [...ALL_WEEKDAYS];
    if (!minutes || minutes.length !== 1 || !hours) return null;
    const base = { weekdays, monthDay: null, minute: minutes[0]!, hour: hours[0]!, everyHours: null, untilHour: null };
    if (monthDays) {
      if (rawDays || monthDays.length !== 1 || monthDays[0]! > 28 || hours.length !== 1) return null;
      return { ...base, kind: 'monthly', weekdays: [...ALL_WEEKDAYS], monthDay: monthDays[0]! };
    }
    if (hours.length === 1) return { ...base, kind: 'days' };
    const every = hours[1]! - hours[0]!;
    if (every > 12 || hours.some((h, i) => i > 0 && h - hours[i - 1]! !== every)) return null;
    return { ...base, kind: 'hours', everyHours: every, untilHour: hours[hours.length - 1]! };
  } catch {
    return null;
  }
}

/**
 * A timetable's words: a routine's for one time a day («Cada día, 9:00»); «Cada 2 horas, de 8:00 a 20:00,
 * de lunes a viernes», or «Cada día a las 9:00 y 17:00» when it starts only twice.
 */
export function describeScheduleWhen(w: ScheduleWhen): string {
  if (w.kind !== 'hours') return describeWhen({ ...w, kind: w.kind });
  const hours = hoursOf(w);
  const days = sortedDays(w.weekdays);
  if (hours.length <= 2) return `${capital(daysWords(days))} a las ${joinEs(hours.map((h) => clock(h, w.minute)))}`;
  const often = w.everyHours === 1 ? 'Cada hora' : `Cada ${w.everyHours} horas`;
  const span = `${often}, de ${clock(hours[0]!, w.minute)} a ${clock(hours[hours.length - 1]!, w.minute)}`;
  return days.length === 7 ? span : `${span}, ${daysWords(days)}`;
}

function daysWords(days: Weekday[]): string {
  if (days.length === 7) return 'cada día';
  if (days.join() === '1,2,3,4,5') return 'de lunes a viernes';
  if (days.join() === '6,7') return 'los fines de semana';
  if (days.length === 1) return `cada ${DAY_NAMES[days[0]!]}`;
  return joinEs(days.map((d) => DAY_NAMES[d]));
}

/**
 * «Cada día, 10:00», «Martes y viernes, 8:30», «Cada hora, de 2:00 a 5:00», «Cada hora, a los 15 minutos»,
 * «Cada 15 de enero, 9:00», «El día 2 de cada mes y cada lunes, 9:30». Null when the line is not one of these.
 */
export function describeSchedule(cron: string | null): string | null {
  if (!cron) return null;
  const fields = scheduleWhen(cron);
  if (fields) return describeScheduleWhen(fields);
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return null;
  try {
    const minutes = values(f[0]!, 0, 59);
    const hours = values(f[1]!, 0, 23);
    const monthDays = values(f[2]!, 1, 31);
    const months = values(f[3]!, 1, 12);
    // Cron counts Sunday as 0 or 7; Ghostaff's weekdays are ISO, 1 Monday … 7 Sunday.
    const rawDays = values(f[4]!, 0, 7);
    const weekdays = rawDays ? ([...new Set(rawDays.map((d) => (d === 0 ? 7 : d)))].sort((a, b) => a - b) as Weekday[]) : null;
    if (!minutes || minutes.length !== 1) return null;
    const minute = minutes[0]!;

    if (!hours) {
      if (monthDays || months || weekdays) return null;
      return minute === 0 ? 'Cada hora, en punto' : `Cada hora, a los ${minute} minutos`;
    }
    const at = hours.length === 1 ? `, ${clock(hours[0]!, minute)}` : ` a las ${joinEs(hours.map((h) => clock(h, minute)))}`;

    if (months) {
      if (months.length !== 1 || !monthDays || monthDays.length !== 1 || weekdays) return null;
      return `Cada ${monthDays[0]} de ${MONTHS[months[0]! - 1]}${at}`;
    }
    if (monthDays) {
      if (monthDays.length !== 1) return null;
      const day = `El día ${monthDays[0]} de cada mes`;
      return weekdays ? `${day} y ${daysWords(weekdays)}${at}` : `${day}${at}`;
    }
    return `${capital(daysWords(weekdays ?? [1, 2, 3, 4, 5, 6, 7]))}${at}`;
  } catch {
    return null;
  }
}

const WALL = new Intl.DateTimeFormat('en-US', { timeZone: DEFAULT_TIMEZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Madrid's clock at an instant, as if it were UTC: its fields are the wall's. */
function wallOf(at: Date): Date {
  const p = Object.fromEntries(WALL.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return new Date(Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!));
}

/** The instant Madrid's clock reads `wall` (a Date whose UTC fields are the wall's); the first one, when the clock repeats an hour. */
function instantOf(wall: Date): Date {
  let at = new Date(wall.getTime());
  for (let i = 0; i < 2; i++) at = new Date(at.getTime() - (wallOf(at).getTime() - wall.getTime()));
  return at;
}

/** How far ahead nextStart looks: a yearly line starts within it. */
const LOOK_AHEAD_DAYS = 370;

/**
 * When a cron line next starts after `now`, Madrid time, or null for none (no line, or one this cannot read). As cron
 * does, a line with both a day of the month and weekdays starts on either.
 */
export function nextStart(cron: string | null, now: Date = new Date()): Date | null {
  if (!cron) return null;
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return null;
  let minutes: number[] | null, hours: number[] | null, monthDays: number[] | null, months: number[] | null, weekdays: number[] | null;
  try {
    minutes = values(f[0]!, 0, 59);
    hours = values(f[1]!, 0, 23);
    monthDays = values(f[2]!, 1, 31);
    months = values(f[3]!, 1, 12);
    weekdays = values(f[4]!, 0, 7)?.map((d) => d % 7) ?? null;
  } catch {
    return null;
  }
  const all = (n: number, from = 0) => Array.from({ length: n }, (_, i) => i + from);
  const today = wallOf(now);
  for (let d = 0; d <= LOOK_AHEAD_DAYS; d++) {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + d));
    if (months && !months.includes(day.getUTCMonth() + 1)) continue;
    const onMonthDay = monthDays?.includes(day.getUTCDate());
    const onWeekday = weekdays?.includes(day.getUTCDay());
    if (monthDays && weekdays ? !onMonthDay && !onWeekday : onMonthDay === false || onWeekday === false) continue;
    for (const h of hours ?? all(24)) {
      for (const m of minutes ?? all(60)) {
        const at = instantOf(new Date(day.getTime() + (h * 60 + m) * 60_000));
        if (at.getTime() > now.getTime()) return at;
      }
    }
  }
  return null;
}
