import { type Decision, type DecisionAnswer, type DecisionOption, RULE_KIND } from '@ghostaff/shared';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** `2026-12` → `diciembre`. */
export const monthName = (month: string): string => MONTHS_LONG[Number(month.slice(5, 7)) - 1] ?? month;

/** `2026-11-07` → `7 nov`. */
export function shortDate(isoDate: string): string {
  const [, m, d] = isoDate.slice(0, 10).split('-');
  const month = MONTHS[Number(m) - 1];
  return month && d ? `${Number(d)} ${month}` : isoDate;
}

/** One line on what was answered and whether the agent has it yet. */
export function answerLabel(a: DecisionAnswer, agent: string, options: DecisionOption[] = []): string {
  const chosen = a.option ? options.find((o) => o.id === a.option)?.text : null;
  const what = a.answer === 'nota' ? 'Con palabras' : chosen ? `«${chosen}»` : a.answer === 'ok' ? 'OK' : 'No';
  const who = a.byName ? ` de ${a.byName}` : '';
  const where = a.source === 'app' && !a.writtenBackAt ? ` · ${agent} aún no lo ha recogido` : ` · ${agent} ya lo tiene`;
  return `${what}${who}${where}`;
}

/** What was answered, as one line of a chat: «Elegiste: El viernes», «Ana respondió: «…»». `me` is the viewer's name there. */
export function answerSummary(d: Decision, me: string | null): string {
  const a = d.answer!;
  const mine = !!me && a.byName === me;
  const who = a.byName ?? 'Alguien';
  if (a.answer === 'nota') return `${mine ? 'Respondiste' : `${who} respondió`}: «${a.note ?? ''}»`;
  if (a.answer === 'no' && !a.option) return mine ? 'Dijiste que no' : `${who} dijo que no`;
  if (d.toDo) return mine ? 'Lo marcaste como hecho' : `${who} lo marcó como hecho`;
  if (d.kind === RULE_KIND) return mine ? 'Firmaste la regla' : `${who} firmó la regla`;
  const what = (a.option ? d.options.find((o) => o.id === a.option)?.text : d.recommendation?.trim()) || 'Sí';
  return `${mine ? 'Elegiste' : `${who} eligió`}: ${what}`;
}

/** A local `YYYY-MM-DD` for today, to compare with a decision's `dueOn`. */
export function todayIso(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;

/** When a decision stops being useful, in words, and whether that is today or past. */
export function dueLabel(dueOn: string, today = todayIso()): { text: string; urgent: boolean } {
  const days = dayNumber(dueOn) - dayNumber(today);
  if (days < 0) return { text: `Venció el ${shortDate(dueOn)}`, urgent: true };
  if (days === 0) return { text: 'Vence hoy', urgent: true };
  if (days === 1) return { text: 'Vence mañana', urgent: false };
  return { text: `Vence el ${shortDate(dueOn)}`, urgent: false };
}

/** `quien-pago` → `Quien pago`: a decision kind as a person reads it. */
export function kindLabel(kind: string): string {
  const words = kind.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** An instant as «10:30» today, else «7 nov». */
export function whenLabel(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (todayIso(at) === todayIso(now)) return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return shortDate(todayIso(at));
}

/** The first line an agent said, without markdown marks: what a folded row shows. */
export function firstLine(text: string | null): string {
  const line = (text ?? '').split('\n').map((l) => l.replace(/^[#>*\-•\s]+/, '').replace(/\*\*/g, '').trim()).find(Boolean);
  return line ?? 'Hecho.';
}

/** The day `n` days after an AAAA-MM-DD one. */
export const shiftDay = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The seven days of a day's week, from Monday. */
export function weekOf(day: string): string[] {
  const monday = shiftDay(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
}
