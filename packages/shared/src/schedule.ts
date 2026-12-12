// An agent's own timetable (agents.schedule): a cron line, Madrid time (AGENT_SCHEDULE_TIMEZONE), set
// from its definition. This turns the shapes those lines take into the words its sheet shows
// («Martes y viernes, 8:30»); a line it cannot say plainly is null, and the screen says only that it
// has its own timetable. Routines, which people make, are fields and have describeWhen (routines.ts).

import { clock, DAY_NAMES, type Weekday } from './routines';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** The values a cron field lists, or null for `*` or a shape this does not read (steps, names). */
function values(field: string, min: number, max: number): number[] | null {
  if (field === '*') return null;
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) throw new Error('unreadable');
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (from < min || to > max || from > to) throw new Error('unreadable');
    for (let v = from; v <= to; v++) out.add(v);
  }
  return [...out].sort((a, b) => a - b);
}

function joinEs(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} y ${words[words.length - 1]}`;
}

const capital = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

function daysWords(days: Weekday[]): string {
  if (days.length === 7) return 'cada día';
  if (days.join() === '1,2,3,4,5') return 'de lunes a viernes';
  if (days.join() === '6,7') return 'los fines de semana';
  if (days.length === 1) return `cada ${DAY_NAMES[days[0]!]}`;
  return joinEs(days.map((d) => DAY_NAMES[d]));
}

/**
 * «Cada día, 10:00», «Martes y viernes, 8:30», «Cada día a las 2:00, 3:00, 4:00 y 5:00», «Cada hora, a los 15 minutos»,
 * «Cada 15 de enero, 9:00», «El día 2 de cada mes y cada lunes, 9:30». Null when the line is not one of these.
 */
export function describeSchedule(cron: string | null): string | null {
  if (!cron) return null;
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
