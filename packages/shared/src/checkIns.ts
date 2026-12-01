// Dirección's questions (docs/plans/ongoing/direccion-goes-after-you.md, «Check-ins»): what the
// person picks to be asked, and when, in a personal space. Each one turned on is a routine of
// Dirección's with `check_in` set to its key (supabase/migrations/20261202100000_check_ins.sql):
// the tick fires it like any routine and Dirección asks the question in its chat, with a push.
// Off by default; generic first (decision 4), and none leans on one kind of person (decision 6).

import type { RoutineWhen, Weekday } from './routines';

export const CHECK_IN_KEYS = ['dia', 'semana', 'preocupa', 'gastos', 'sueno', 'entreno'] as const;
export type CheckInKey = (typeof CHECK_IN_KEYS)[number];

export interface CheckIn {
  key: CheckInKey;
  /** What the person reads in the catalogue, and the routine's title. */
  question: string;
  /** When it fires unless the person picks another hour. */
  when: RoutineWhen;
  /** What Dirección is asked each time it fires: the routine's instruction. */
  instruction: string;
  /** One-tap answers that fit the question, offered as a hint to Dirección. */
  answers: string[];
}

const days = (...d: Weekday[]): RoutineWhen => ({ kind: 'days', weekdays: d, monthDay: null, hour: 0, minute: 0 });
const at = (w: RoutineWhen, hour: number, minute = 0): RoutineWhen => ({ ...w, hour, minute });
const EVERY_DAY = days(1, 2, 3, 4, 5, 6, 7);

export const CHECK_INS: readonly CheckIn[] = [
  {
    key: 'dia',
    question: '¿Qué has hecho hoy?',
    when: at(days(1, 2, 3, 4, 5), 21),
    instruction: 'Pregúntame qué he hecho hoy.',
    answers: ['Un día normal', 'Mucho lío', 'Te mando un audio'],
  },
  {
    key: 'semana',
    question: '¿Qué quieres sacar esta semana?',
    when: at(days(1), 9),
    instruction: 'Pregúntame qué quiero sacar esta semana.',
    answers: ['Lo de siempre', 'Te mando un audio'],
  },
  {
    key: 'preocupa',
    question: '¿Qué te preocupa?',
    when: at(days(7), 20),
    instruction: 'Pregúntame qué me preocupa ahora mismo.',
    answers: ['Nada especial', 'Te lo cuento'],
  },
  {
    key: 'gastos',
    question: '¿Algún gasto?',
    when: at(EVERY_DAY, 21, 30),
    instruction: 'Pregúntame si he tenido algún gasto hoy.',
    answers: ['Ninguno', 'Sí, te lo digo'],
  },
  {
    key: 'sueno',
    question: '¿Cómo has dormido?',
    when: at(EVERY_DAY, 9),
    instruction: 'Pregúntame cómo he dormido.',
    answers: ['Bien', 'Regular', 'Mal'],
  },
  {
    key: 'entreno',
    question: '¿Cómo va el entreno?',
    when: at(days(1, 3, 5), 20),
    instruction: 'Pregúntame cómo va el entreno.',
    answers: ['Hecho', 'Hoy no', 'Te cuento'],
  },
];

export const isCheckInKey = (v: unknown): v is CheckInKey => typeof v === 'string' && (CHECK_IN_KEYS as readonly string[]).includes(v);

export function checkInOf(key: CheckInKey): CheckIn {
  return CHECK_INS.find((c) => c.key === key)!;
}
