// Why an agent's own run (its timetable's, or an extra one) found nothing to take, as data
// (docs/plans/ongoing/company-runs-between-answers.md, slice 1). The agent ends its last message with one of four
// words; the engine takes it out before anyone reads the message and keeps it on the run (agent_runs.nothing_why),
// for Dirección's weekly review. It is the agent's own claim, so the review sets it beside what the runs left. Only
// the four words are ever kept, never a sentence: a run can read its chat with people, and the whole team reads the
// review.

import { tellsNothing } from '@ghostaff/shared/services';
import { withoutPing } from './ping';

/** What a scheduled run's last message is when there is nothing to tell. */
export const NOTHING_NEW = 'SIN NOVEDAD';

export const NOTHING_WHY = {
  no_approved_work: 'no hay trabajo aprobado',
  waiting_person: 'todo lo que queda espera a una persona',
  waiting_outside: 'todo lo que queda espera a algo de fuera, como la CI o un proveedor',
  all_done: 'está todo hecho de verdad y no falta nada por aprobar',
} as const;

export type NothingWhy = keyof typeof NOTHING_WHY;

/** The runs an agent makes on its own to find work: only theirs count, never one a person, a routine or an answer started. */
const LOOKING_FOR_WORK: readonly string[] = ['schedule', 'fill'];
export const looksForWork = (origin: string): boolean => LOOKING_FOR_WORK.includes(origin);

/** What a run that looks for work is asked to end with when it found none. */
export const NOTHING_WHY_LINE =
  'Si en esta ejecución no encontraste trabajo que hacer, acaba tu último mensaje con una línea aparte, `<sin_trabajo>motivo</sin_trabajo>`, donde motivo es una de estas palabras y nada más: ' +
  Object.entries(NOTHING_WHY)
    .map(([why, says]) => `\`${why}\` (${says})`)
    .join(', ') +
  `. Es lo único que puede acompañar a \`${NOTHING_NEW}\`. Nadie la lee en tu mensaje: sirve para que Dirección vea a quién le falta trabajo y por qué. Si hiciste algo, no la pongas. ` +
  'Si viste trabajo que espera un sí (`no_approved_work`), deja la lista al día en tu carpeta del registro, un punto por cosa: qué es, por qué vale la pena y qué sí espera, sin nada de una conversación privada. De ahí lo propone Dirección.';

/**
 * The line it ends with: on a line of its own, perhaps after a label («Motivo:»), or right after `SIN NOVEDAD`; closed,
 * or badly closed. The tag named inside a sentence is that sentence's, and stays.
 */
const TAG =
  /(?:(?<=^|\n)[ \t]*(?:[^\n<:]{0,20}:[ \t]*)?|(?<=SIN NOVEDAD[`*.]*[ \t]+))[`*]*<sin_trabajo>(?:([^<]*)<\/?sin_trabajo>?|([a-z_ \t]*))[`*]*[ \t]*(?=\n|$)/gi;

/** A run's last message without its `<sin_trabajo>`, and the reason in it: null with none, or with words that are none of the four. */
export function takeNothingWhy(said: string): { text: string; why: NothingWhy | null } {
  const found = [...said.matchAll(TAG)].pop();
  if (!found) return { text: said, why: null };
  const word = (found[1] ?? found[2] ?? '').trim();
  const text = said.replace(TAG, '').trim();
  // With nothing else in the message but its ping level, the agent had nothing to tell.
  const rest = withoutPing(text).trim();
  return { text: !rest || tellsNothing(rest) ? NOTHING_NEW : text, why: Object.hasOwn(NOTHING_WHY, word) ? (word as NothingWhy) : null };
}

/** One run as the count needs it (agent_runs). */
export interface OwnRun {
  origin: string;
  state: string;
  nothing_why: string | null;
  noteworthy: boolean;
  pushed_code: boolean;
  pushed_work: boolean;
  decisions_opened: number;
}

/** An agent most of whose own runs this week found nothing to take, though not because all was done. */
export interface WithoutWork {
  /** Its own runs that finished, and how many of them said they found nothing and left neither code nor a decision. */
  ownRuns: number;
  foundNothing: number;
  /** Those, by the reason the agent gave. */
  reasons: Partial<Record<NothingWhy, number>>;
  /** Runs that said they found nothing yet pushed code or opened a decision: what they left contradicts them. */
  contradicted: number;
  /** What its own runs left: how many pushed code, only added files to the record, opened a decision, or told people something. */
  left: { code: number; filesOnly: number; decisions: number; told: number };
}

/** The fewest empty runs in the week that make a pattern. */
const EMPTY_RUNS = 2;

/** Whether an agent was left without work this week, from its runs; null when not, or when no run gave a reason. */
export function withoutWork(runs: OwnRun[]): WithoutWork | null {
  const own = runs.filter((r) => looksForWork(r.origin) && r.state === 'done');
  const leftSomething = (r: OwnRun) => r.pushed_code || r.decisions_opened > 0;
  const said = own.filter((r) => r.nothing_why !== null);
  const empty = said.filter((r) => !leftSomething(r));
  const short = empty.filter((r) => r.nothing_why !== 'all_done');
  if (short.length < EMPTY_RUNS || short.length * 2 < own.length) return null;
  const reasons: WithoutWork['reasons'] = {};
  for (const r of empty) {
    const why = r.nothing_why as NothingWhy;
    reasons[why] = (reasons[why] ?? 0) + 1;
  }
  return {
    ownRuns: own.length,
    foundNothing: empty.length,
    reasons,
    contradicted: said.length - empty.length,
    left: {
      code: own.filter((r) => r.pushed_code).length,
      filesOnly: own.filter((r) => r.pushed_work && !r.pushed_code).length,
      decisions: own.filter((r) => r.decisions_opened > 0).length,
      told: own.filter((r) => r.noteworthy).length,
    },
  };
}
