// Dirección looks after the team (docs/plans/ongoing/agent-sheet.md, slice 3). Every main agent has three
// routines that are the organisation's (`agent_routines.duty`): a short daily check, a weekly look at how the team
// worked, and a monthly look at its shape (agents-under-agents.md, decision 12: who answers to whom, what merges into
// a skill, what splits, goes or needs a new definition, by the rule in AGENT_OR_SKILL). When one fires, the engine reads how each agent is doing from the database (its runs, what
// failed, the fires its timetable skipped, the decisions waiting for a person, who it answers to) and the
// state of the organisation's AI accounts, and gives that to Dirección in its chat. It proposes with the
// settings tools, in the members-only view of a turn nobody asked for (agent-settings.md, decision 8), so its
// cards reach the owners' Decisiones.
//
// The engine keeps the promises, not the prompt: a quiet day costs no turn at all (worthADailyTurn); at most
// TEAM_PROPOSALS_PER_WEEK proposals a week between the reviews; and a proposal an owner said no to is never
// made again as it was within NO_AGAIN_DAYS (proposalRefusal). The memory is the reviews' own action cards and the
// decisions they opened (team_review_proposals): what each proposed and what became of it, kept where approving or
// answering writes it. It may raise how much an agent decides alone only by the one step a streak of OKs earned
// (unearnedRaise).

import { KEY_KNOWLEDGE_PATH, kebab } from '@ghostaff/shared/record';
import { AGENT_OR_SKILL, AUTONOMY_NAMES, autonomyLevel, type AutonomyLevel, describeSchedule, describeWhen, estimateCostUsd, nextLevel, type TeamDuty, type Weekday } from '@ghostaff/shared';
import { AUTONOMY_STREAK } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DECISION_TOOL } from './decisionAsks';
import { WORK_TOOL } from './workProposals';
import { NOTHING_WHY, type OwnRun, type WithoutWork, withoutWork } from './nothingToDo';
import { firedBetween } from './runner';
import { sameState } from './settings';
import { type PhotoState, type WidgetNeed, widgetNeed, type WidgetsNow, widgetsNow } from './widgetCare';

/** At most this many proposals a week between the reviews (agent-sheet.md, decision 6). */
export const TEAM_PROPOSALS_PER_WEEK = 2;

/** A proposal said no to is not made again, as it was, for this long: after it, enough has changed to ask again. */
export const NO_AGAIN_DAYS = 60;

const DAY_MS = 86_400_000;

const AUTONOMY_TOOL = 'settings_agent_autonomy';

/** How one agent did, as the review reads it. Only agents every member may see. */
export interface AgentHealth {
  id: string;
  name: string;
  department: string;
  /** `chat_only`, `own_runner`, or `old_system` (Órdago's jobs). */
  runs: 'chat_only' | 'own_runner' | 'old_system';
  /** Its own timetable in words, or `null` when it works only when asked (its routines aside). */
  timetable: string | null;
  /** Who it answers to, or null when nobody does (they left). */
  answersTo: string | null;
  lastRunAt: string | null;
  /** Its runs in the last day and the last seven: finished, failed, and fires of its timetable held back. */
  day: { done: number; failed: number; skipped: number };
  week: { done: number; failed: number; skipped: number };
  /** Its latest failures this week, newest first, with what it said. */
  failures: Array<{ at: string; said: string }>;
  /** Why its timetable's fires were held back in the last day, one entry per fire. */
  daySkippedWhy: string[];
  /** Why its timetable's fires were held back this week, by reason (busy, daily_cap, ci_busy…). */
  skippedWhy: Record<string, number>;
  /** Its timetable fired this week and it did not run once. */
  idle: boolean;
  /** Most of its own runs this week found nothing to take, and why, as it says (nothingToDo.ts); null when not. */
  withoutWork: WithoutWork | null;
  /** Decisions of its waiting for a person, and how many days the oldest has waited. */
  decisionsWaiting: number;
  oldestWaitingDays: number | null;
  /** Kinds of thing whose last AUTONOMY_STREAK answers were all a plain OK: the weekly review may propose the next level. */
  earned: EarnedStep[];
  /** Its widgets (its photo), null with none, and what they need (widgetCare.ts): the weekly review looks at it. */
  widgets: WidgetsNow | null;
  widgetsNeed: WidgetNeed | null;
}

/** One step up in how much an agent decides alone, earned by a streak of OKs (autonomy_streaks). */
export interface EarnedStep {
  /** `tray:<name>` or `decision:<tipo>`. */
  kind: string;
  title: string;
  level: AutonomyLevel | null;
  next: AutonomyLevel;
  /** What people answered every time: the tray's first action, or OK. */
  yes: string;
}

/** One of the organisation's AI accounts, for a subscription running out or failing. */
export interface AiAccountHealth {
  name: string;
  status: string;
  why: string | null;
  /** What Anthropic last said of its limits, as stored (connections.limits). */
  limits: unknown;
}

/** A proposal a review made, and what became of it. */
export interface PastProposal {
  tool: string;
  input: Record<string, unknown>;
  label: string;
  /** A card's, or a decision's: `withdrawn` when the agent took it back unanswered, `rejected` when people said no or picked another option. */
  status: 'pending' | 'running' | 'done' | 'failed' | 'rejected' | 'withdrawn';
  createdAt: string;
  decidedAt: string | null;
}

/**
 * A job of the legacy engine that tried to run without its agent row in Ghostaff (stray_jobs, agent-sheet.md
 * slice 4): the job refuses to start, or ran on an image from before it asked, and nobody sees its work.
 */
export interface StrayJob {
  slug: string | null;
  /** An agent of the organisation has its slug: moved to our runner or to chat, its old timetable still on. */
  alreadyInGhostaff: boolean;
  account: string;
  lastSeenAt: string;
  times: number;
}

/** What became of a Claude subscription's week: what its last reading said, and how long before the reset that was. */
export interface CreditWeek {
  account: string;
  resetsAt: string;
  /** 0 to 1, at the last reading; what was left then expired at the reset, unless it was used unread. */
  used: number;
  hoursBeforeReset: number;
  /** Its reset has passed: what it did not use is gone. */
  over: boolean;
}

/** What one agent used of the subscriptions in the last seven days, and what came of it. */
export interface AgentCredit {
  /** Null for the agents not every member may see, together. */
  agentId: string | null;
  name: string;
  /** At list price, in dollars, sub-agents included: what it weighs against the others, not money paid. */
  usd: number;
  /** Runs that ended, and how many of them told people something, opened a decision or pushed to a repo. */
  runs: number;
  useful: number;
  /** The same, of its extra runs from spare credit. */
  extraRuns: number;
  extraUseful: number;
}

export interface Credit {
  weeks: CreditWeek[];
  agents: AgentCredit[];
}

/**
 * What the monthly look at the team's shape reads of one agent, besides its health (agents-under-agents.md,
 * decision 12): what it is, what it may reach, when it works, whom it answers to, and what came of its work and its
 * questions in SHAPE_DAYS.
 */
export interface AgentShape {
  id: string;
  name: string;
  /** Its job in one or two sentences, as its card shows it. */
  description: string | null;
  /** The start of its instructions (`agents.task`, the record's `agentes/<slug>/AGENTS.md`), and how long they are. */
  instructions: { start: string; length: number } | null;
  /** The organisation's keys it gets, by name; the connected accounts it may use (null: every one); Google. */
  keys: string[];
  accounts: string[] | null;
  google: string;
  /** Its own timetable in words, and its scheduled tasks. */
  timetable: string | null;
  routines: Array<{ title: string; when: string; paused: boolean }>;
  /** The person it answers to, or its boss when it is a helper; and its helpers, by name. */
  answersTo: { person: string } | { agent: string } | null;
  helpers: string[];
  /** Its runs in SHAPE_DAYS, and how many told people something, opened a decision or pushed code. */
  runs: number;
  useful: number;
  /** Its decisions in SHAPE_DAYS: asked, answered, and answered against what it recommended (a no, another option, or words). */
  decisions: { asked: number; answered: number; against: number };
}

/** How far back the look at the team's shape reads runs and decisions. */
export const SHAPE_DAYS = 30;

/** How much of each agent's instructions the look at the team's shape reads. */
const INSTRUCTIONS_START = 1500;

/**
 * What the list of what the team should know needs (agent-memory.md decision 18; keyKnowledge.ts): whether the main
 * agent has made it, and what people asked this week that the record didn't hold, only of the agents every member
 * sees, as the rest of the report.
 */
export interface KnowledgeGaps {
  listed: boolean;
  unanswered: Array<{ at: string; agent: string; missing: string }>;
}

/** The most unanswered questions a weekly review reads. */
export const UNANSWERED_MAX = 20;

export interface TeamReport {
  agents: AgentHealth[];
  /** Only for the look at the team's shape (`team_shape`): each agent every member sees, as AgentShape says. */
  shape?: AgentShape[];
  /** Legacy jobs without their row seen in the last seven days; `times` counts attempts, retries included. */
  strays: StrayJob[];
  aiAccounts: AiAccountHealth[];
  /** What the reviews proposed in the last NO_AGAIN_DAYS, newest first. */
  proposals: PastProposal[];
  credit: Credit;
  knowledge: KnowledgeGaps;
}

/** The database as the reviews need it (service role). */
export interface TeamStore {
  /** `duty` says which review reads it: only `team_shape` reads the team's shape. */
  report(orgId: string, now: Date, duty?: TeamDuty): Promise<TeamReport>;
  proposals(orgId: string, since: Date): Promise<PastProposal[]>;
}

/**
 * Whether the daily review has anything new to look at: a run that failed or a fire held back in the last day,
 * or an AI account that is not working. On a quiet day it costs no turn. What lasts (an idle agent, a decision
 * waiting, an agent nobody answers for) is the weekly review's, so the daily one does not repeat it every day.
 */
export function worthADailyTurn(r: TeamReport): boolean {
  return (
    r.agents.some((a) => a.day.failed > 0 || a.daySkippedWhy.some((why) => !ROUTINE_HOLDS.includes(why))) ||
    r.aiAccounts.some((x) => x.status !== 'ok') ||
    r.strays.length > 0
  );
}

/** Fires held back by design (another run going, the CI busy): no news for the daily review. */
const ROUTINE_HOLDS = ['busy', 'ci_busy'];

/**
 * Why a review should not take a turn now, or null when it should: with no AI account working the turn could
 * not be written, and a team that is only Dirección has no shape to look at.
 */
export function reviewHeld(duty: TeamDuty, r: TeamReport): string | null {
  if (!r.aiAccounts.some((x) => x.status === 'ok')) return 'no_ai_account';
  if (duty === 'team_shape' && r.agents.length <= 1) return 'no_team';
  // A team of Dirección alone has no shape to look at, but its list of what to know may still need its weekly review.
  if (duty === 'team_weekly' && r.agents.length <= 1 && r.knowledge.listed && !r.knowledge.unanswered.length) return 'no_team';
  if (duty === 'team_daily' && !worthADailyTurn(r)) return 'quiet';
  return null;
}

/** Why the engine refuses a review's proposal, in words the agent reads; null when it may make it. */
export function proposalRefusal(past: PastProposal[], tool: string, input: Record<string, unknown>, now: Date): string | null {
  const week = past.filter((p) => now.getTime() - new Date(p.createdAt).getTime() < 7 * DAY_MS);
  const same = past.filter((p) => p.tool === tool && sameState(subjectOf(tool, p.input), subjectOf(tool, input)));
  if (same.some((p) => p.status === 'pending')) return 'Esa misma propuesta ya está esperando a que la decidan: no la repitas.';
  const no = same.find((p) => p.status === 'rejected');
  if (no) return `Esa misma propuesta la rechazaron el ${no.decidedAt?.slice(0, 10) ?? no.createdAt.slice(0, 10)}: no la vuelvas a hacer así. Si algo ha cambiado, cuéntalo en tu mensaje.`;
  if (week.length >= TEAM_PROPOSALS_PER_WEEK) return `Ya has hecho ${TEAM_PROPOSALS_PER_WEEK} propuestas esta semana, el máximo: cuéntalo en tu mensaje y propónlo otra semana si sigue haciendo falta.`;
  return null;
}

/**
 * What a proposal is about, so a reworded copy is still the same proposal: who and what it changes (the ids
 * in it), or for a new agent the department it would work in; the whole input when it has neither.
 */
export function subjectOf(tool: string, input: Record<string, unknown>): Record<string, unknown> {
  if (tool === 'settings_create_agent') return { department: input.department ?? null };
  if (tool === AUTONOMY_TOOL) return { agent_id: input.agent_id ?? null, kind: input.kind ?? null };
  // A decision has no ids: its class and its question, as the record writes them, so «¿Juntamos X?» is the same one.
  if (tool === DECISION_TOOL) return { tipo: kebab(String(input.tipo ?? ''), 40), pregunta: kebab(String(input.pregunta ?? ''), 300) };
  const ids = Object.entries(input).filter(([k]) => k.endsWith('_id'));
  return ids.length ? Object.fromEntries(ids) : input;
}

/**
 * Why a turn nobody asked for may not raise how much an agent decides alone, or null: only the weekly review may,
 * by the step a streak earned. `agents` is what that review read; none in any other turn.
 */
export function unearnedRaise(agents: AgentHealth[], tool: string, input: Record<string, unknown>): string | null {
  if (tool !== AUTONOMY_TOOL || (input.level !== 'veto' && input.level !== 'alone')) return null;
  const step = agents.find((a) => a.id === input.agent_id)?.earned.find((e) => e.kind === input.kind);
  if (step?.next === input.level) return null;
  return step
    ? `Se sube de un paso en un paso: aquí solo puedes proponer «${step.next}».`
    : `Sin que nadie te lo pida, solo en el repaso semanal propones que un agente decida más solo, y solo donde lo dice earned_autonomy, con ${AUTONOMY_STREAK} OK seguidos: aquí no. Si crees que conviene otro cambio, cuéntalo en tu mensaje.`;
}

/** Checks a review's proposal against the steps `agents` earned and what the reviews proposed before. */
export async function checkProposal(store: TeamStore, orgId: string, agents: AgentHealth[], tool: string, input: Record<string, unknown>, now: Date): Promise<string | null> {
  const unearned = unearnedRaise(agents, tool, input);
  if (unearned) return unearned;
  return proposalRefusal(await store.proposals(orgId, new Date(now.getTime() - NO_AGAIN_DAYS * DAY_MS)), tool, input, now);
}

/** What both reviews say of a legacy job without its row (agent-sheet.md, slice 4). */
const STRAYS_LINE =
  'Si hay algo en old_system_without_ghostaff, nómbralo siempre: es un agente del sistema antiguo que intentó trabajar sin existir en Ghostaff, así que no arranca (o lo que hizo no lo ve nadie). Si ya está en Ghostaff (already_in_ghostaff), se pasó a otro motor y solo queda apagar su horario en el sistema antiguo: no hay que darlo de alta. Si no, lo da de alta en Ghostaff una persona del equipo técnico (org add-agents), o se apaga su horario en el sistema antiguo. times cuenta intentos, reintentos incluidos.';

/** What the weekly review does about the team's widgets (agent-photo.md, «Kept alive»). */
const WIDGETS_LINE =
  'Los widgets son lo que la gente ve de cada agente sin preguntarle. En widgets_need ves a quién le falta algo: none_yet (ninguno), out_of_date (trabaja y enseña datos viejos), only_one (uno solo) o too_many (demasiados). ' +
  'Un agente con runs own_runner ya lo lee en su próxima ejecución y lo arregla él: nómbralo solo si sigue así aunque esta semana haya trabajado. De los demás, di cuál conviene y qué enseñaría, para que alguien se lo pida en su chat. ' +
  'Si eres tú quien no tiene o los tiene viejos, arréglalo ahora con photo_write: ponlos al día, o deja en propuesta el primero.';

/** What the weekly review does about an agent left without work (company-runs-between-answers.md, slice 1). */
const WITHOUT_WORK_LINE =
  'Si un agente tiene left_without_work, nómbralo siempre: la mayoría de las veces que se puso a trabajar solo esta semana (found_nothing de own_runs) no encontró nada que hacer. ' +
  `Di el motivo con tus palabras y con su cifra. reasons cuenta los que dio: ${Object.entries(NOTHING_WHY).map(([why, says]) => `${why}, ${says}`).join('; ')}. ` +
  'El motivo es lo que dice el propio agente, no algo comprobado: cuéntalo como suyo, junto a lo que sí dejó (left: código, solo ficheros del registro, decisiones, mensajes) y a sus decisiones pendientes. ' +
  'Si no cuadran (contradicted, o dice que espera a una persona y no tiene ninguna decisión abierta), dilo. ' +
  `Si le falta trabajo aprobado, busca en el registro lo que ya hay escrito para él (listar_registro, leer_registro: su carpeta en agentes/ y en memoria/agentes/) y propón con ${WORK_TOOL} una sola cosa: si dos o más esperan el mismo tipo de sí, la regla que las libera; si no, la que más valga. ` +
  'Lo que no esté escrito no lo propongas: di qué falta. No hay que gastar las dos propuestas.';

const DAILY = [
  'Es tu repaso diario del equipo: te lo lanza tu horario y nadie está esperando delante.',
  'Cuenta, para quien es propietario y en pocas líneas, solo lo que pida que alguien haga algo: un fallo que se repite (y su motivo), un agente que no trabaja cuando le toca, una decisión que lleva días esperando, alguien a quien no responde nadie, una cuenta de IA que falla o se agota. Con la cifra o la fecha que lo muestra.',
  STRAYS_LINE,
];

/** What the weekly review does about the list of what the team should know (keyKnowledge.ts). */
const KNOWLEDGE_LINE =
  'Repasa también tu lista de lo que hay que saber (guardar_claves). En knowledge ves si ya existe (listed) y lo que la gente preguntó esta semana que el registro no tenía (unanswered). ' +
  'Si no existe y sabes a qué se dedica la organización, hazla. Si algo de unanswered es importante para trabajar, añádelo como pendiente; si algo pendiente ya está en el registro (búscalo), márcalo como sabido con sus ficheros. Si no cambia nada, no la guardes. ' +
  'En tu mensaje, solo si cambió, una línea con qué cambió.';

const WEEKLY = [
  'Es tu repaso semanal del equipo: te lo lanza tu horario y nadie está esperando delante.',
  'Mira cómo ha trabajado: si a un agente le conviene más trabajo o menos, o cambiar cuándo trabaja. La forma del equipo (añadir, juntar, separar o quitar un agente, quién va a cargo de quién, redefinir uno) es de tu repaso mensual: aquí solo lo que no pueda esperar a él.',
  STRAYS_LINE,
  'Mira también el crédito de las suscripciones de Claude, en credit: weeks es cuánto se usó de cada semana (over: ya se renovó, y lo que faltaba hasta el 100% se perdió; si hours_before_reset es alto, esa cifra se queda corta), y agents, qué gastó cada agente en 7 días (usd es a precio de lista: sirve para comparar, nadie lo paga) y cuántas de sus ejecuciones dejaron algo (useful). Cuéntalo en dos o tres líneas solo si se perdió más del 20% de una semana, si una cuenta se agotó días antes de renovarse, o si un agente gasta mucho y casi nunca deja nada. Entonces propón una cosa: dar o quitar turnos extra (settings_agent_fills_spare) al agente que mejor o peor los aprovecha, o espaciar su horario. Que sobre crédito sin buen trabajo pendiente no es un problema: no propongas trabajo de relleno.',
  WIDGETS_LINE,
  KNOWLEDGE_LINE,
  `Si un agente tiene algo en earned_autonomy, las últimas ${AUTONOMY_STREAK} veces que una persona le contestó en eso dijo que sí (said) sin corregirle nada: propón con settings_agent_autonomy que decida un paso más solo, con su kind y el level de next_level, y da esa cifra como motivo. Solo ese paso, y no si esta semana ha fallado en algo que lo desaconseje. Una decisión de importancia alta sigue esperando a una persona.`,
];

const SHAPE = [
  'Es tu repaso mensual de la forma del equipo: te lo lanza tu horario y nadie está esperando delante.',
  `Mira cada agente en shape (qué hace, sus instrucciones, qué alcanza, cuándo trabaja, ante quién responde, sus ayudantes, qué dejaron sus ejecuciones y cuántas veces las personas le contestaron en contra de lo que recomendaba en ${SHAPE_DAYS} días) y aplica esta regla: ${AGENT_OR_SKILL}`,
  'Propón, cada cosa con su prueba (la cifra, el permiso o la frase de sus instrucciones que lo muestra): que un agente vaya a cargo de otro (settings_agent_reports_to con boss_agent_id) o vuelva a responder ante una persona (con user_id); juntar dos en uno, pasando uno a habilidad o tarea programada del otro; separar uno; quitar uno que no deja nada; o reescribir la descripción o las instrucciones de uno que no hace lo que dicen.',
  'Lo que tiene herramienta va con ella: quién va a cargo de quién con settings_agent_reports_to, quitar un agente con settings_remove_agent, y el agente nuevo de una separación con settings_create_agent (lo que se lleva del otro, dilo en tu mensaje). Lo que no tiene herramienta (juntar dos en uno, reescribir la descripción o las instrucciones de uno) como una sola decisión para quien es propietario con pedir_decision, que diga el equipo como está y como quedaría, con bloques si caben.',
  'Que un agente responda a menudo en contra de lo que recomendaba no es motivo para quitarlo: es que esas decisiones son de una persona.',
];

/** What the engine tells Dirección when one of its reviews fires, after the conversation. */
export function dutyLine(duty: TeamDuty, instruction: string, report: TeamReport, stamp: string, nothingNew: string): string {
  return [
    `(Ghostaff, ${stamp}:`,
    ...(duty === 'team_daily' ? DAILY : duty === 'team_shape' ? SHAPE : WEEKLY),
    ...(duty === 'team_weekly' && report.agents.some((a) => a.withoutWork) ? [WITHOUT_WORK_LINE] : []),
    `Lo que te pidieron para este repaso: ${instruction}`,
    `Cómo va el equipo, leído ahora de Ghostaff (solo los agentes que ve todo el equipo; semana = últimos 7 días): ${JSON.stringify(reportForModel(report, duty))}`,
    `Si hace falta cambiar algo, propónlo con las herramientas settings_ (mira antes settings_read): cada propuesta con su motivo en tu mensaje, como mucho ${TEAM_PROPOSALS_PER_WEEK} a la semana entre los repasos, contando las decisiones que pides con ${DECISION_TOOL}, y nunca una que ya rechazaron (en recent_proposals ves qué pasó con las tuyas). ${duty === 'team_shape' ? `Lo que no sea configuración, con ${DECISION_TOOL} como arriba.` : 'Lo que no sea configuración, dilo en el mensaje.'}`,
    `Si no hay nada que merezca la atención de una persona, contesta exactamente ${nothingNew}, sin nada más.)`,
  ].join(' ');
}

function reportForModel(r: TeamReport, duty: TeamDuty) {
  return {
    agents: r.agents.map((a) => ({
      id: a.id,
      name: a.name,
      department: a.department,
      runs: a.runs,
      timetable: a.timetable,
      answers_to: a.answersTo,
      last_run_at: a.lastRunAt,
      last_day: a.day,
      last_week: a.week,
      failures: a.failures,
      skipped_why: a.skippedWhy,
      idle: a.idle,
      decisions_waiting: a.decisionsWaiting,
      oldest_waiting_days: a.oldestWaitingDays,
      ...(duty === 'team_weekly' ? { widgets: a.widgets?.count ?? 0, widgets_updated_on: a.widgets?.updatedAt.slice(0, 10) ?? null, widgets_need: a.widgetsNeed } : {}),
      ...(duty === 'team_weekly' && a.withoutWork
        ? {
            left_without_work: {
              own_runs: a.withoutWork.ownRuns,
              found_nothing: a.withoutWork.foundNothing,
              reasons: a.withoutWork.reasons,
              contradicted: a.withoutWork.contradicted,
              left: { code: a.withoutWork.left.code, record_files_only: a.withoutWork.left.filesOnly, decisions: a.withoutWork.left.decisions, messages: a.withoutWork.left.told },
            },
          }
        : {}),
      ...(duty === 'team_weekly' && a.earned.length
        ? { earned_autonomy: a.earned.map((e) => ({ kind: e.kind, name: e.title, said: e.yes, level_now: e.level ? AUTONOMY_NAMES[e.level] : 'sin elegir', next_level: e.next, next_level_means: AUTONOMY_NAMES[e.next] })) }
        : {}),
    })),
    ...(duty === 'team_shape' && r.shape
      ? {
          shape: r.shape.map((a) => ({
            id: a.id,
            name: a.name,
            description: a.description,
            instructions: a.instructions ? { start: a.instructions.start, characters: a.instructions.length } : null,
            keys: a.keys,
            accounts: a.accounts ?? 'todas',
            google: a.google,
            timetable: a.timetable,
            scheduled_tasks: a.routines,
            answers_to: a.answersTo,
            helpers: a.helpers,
            [`runs_${SHAPE_DAYS}d`]: { total: a.runs, left_something: a.useful },
            [`decisions_${SHAPE_DAYS}d`]: { asked: a.decisions.asked, answered: a.decisions.answered, against_its_recommendation: a.decisions.against },
          })),
        }
      : {}),
    ai_accounts: r.aiAccounts,
    ...(duty === 'team_weekly'
      ? {
          credit: {
            weeks: r.credit.weeks.map((w) => ({ account: w.account, resets_at: w.resetsAt, used_percent: Math.round(w.used * 100), hours_before_reset: w.hoursBeforeReset, over: w.over })),
            agents: r.credit.agents.map((a) => ({ name: a.name, usd: a.usd, runs: a.runs, useful: a.useful, extra_runs: a.extraRuns, extra_useful: a.extraUseful })),
          },
        }
      : {}),
    old_system_without_ghostaff: r.strays.map((x) => ({ agent: x.slug, already_in_ghostaff: x.alreadyInGhostaff, account: x.account, last_seen_at: x.lastSeenAt, times: x.times })),
    recent_proposals: r.proposals.map((p) => ({ label: p.label, status: p.status, proposed_on: p.createdAt.slice(0, 10), decided_on: p.decidedAt?.slice(0, 10) ?? null })),
    ...(duty === 'team_weekly'
      ? { knowledge: { listed: r.knowledge.listed, unanswered: r.knowledge.unanswered.map((q) => ({ asked_on: q.at.slice(0, 10), agent: q.agent, missing: q.missing })) } }
      : {}),
  };
}

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

interface RunRow extends OwnRun {
  agent_id: string;
  skip_reason: string | null;
  summary: string | null;
  started_at: string;
}

const tally = (runs: RunRow[]) => ({
  done: runs.filter((r) => r.state === 'done').length,
  failed: runs.filter((r) => r.state === 'failed').length,
  skipped: runs.filter((r) => r.state === 'skipped').length,
});

interface StreakRow {
  agent_id: string;
  kind: string;
  title: string;
  level: string | null;
  yes: string;
}

/**
 * The steps an agent's streaks earned, but those a review already proposed and nobody took: one waiting or said
 * no to, and one an owner approved and took back since (its kind has no level again).
 */
function earnedSteps(rows: StreakRow[], agentId: string, proposals: PastProposal[]): EarnedStep[] {
  return rows.flatMap((s) => {
    const level = s.level === null ? null : autonomyLevel(s.level);
    const next = nextLevel(level);
    if (s.agent_id !== agentId || !next) return [];
    const subject = subjectOf(AUTONOMY_TOOL, { agent_id: agentId, kind: s.kind });
    const past = proposals.filter((p) => p.tool === AUTONOMY_TOOL && sameState(subjectOf(p.tool, p.input), subject));
    if (past.some((p) => p.status === 'pending' || p.status === 'rejected' || (p.status === 'done' && level === null))) return [];
    return [{ kind: s.kind, title: s.title, level, next, yes: s.yes }];
  });
}

interface WeekRow {
  connection_id: string;
  resets_at: string;
  used: number;
  read_at: string;
}

interface OutcomeRow {
  agent_id: string | null;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
}

interface RunsRow {
  agent_id: string;
  runs: number;
  useful: number;
  extra_runs: number;
  extra_useful: number;
}

/** The credit section from its rows: each agent every member sees by name, the others together. */
export function creditFrom(
  weeks: WeekRow[],
  spend: OutcomeRow[],
  runs: RunsRow[],
  names: { accounts: Map<string, string>; agents: Map<string, string> },
  now: Date,
): Credit {
  const agents = new Map<string | null, AgentCredit>();
  const of = (id: string | null) => {
    const key = id !== null && names.agents.has(id) ? id : null;
    const got = agents.get(key) ?? { agentId: key, name: key ? names.agents.get(key)! : 'otros', usd: 0, runs: 0, useful: 0, extraRuns: 0, extraUseful: 0 };
    agents.set(key, got);
    return got;
  };
  for (const s of spend) {
    const tokens = { input: Number(s.input_tokens), output: Number(s.output_tokens), cacheRead: Number(s.cache_read_tokens), cacheWrite: Number(s.cache_write_tokens) };
    of(s.agent_id).usd += s.model ? (estimateCostUsd(s.model, tokens) ?? 0) : 0;
  }
  for (const r of runs) {
    const a = of(r.agent_id);
    a.runs += Number(r.runs);
    a.useful += Number(r.useful);
    a.extraRuns += Number(r.extra_runs);
    a.extraUseful += Number(r.extra_useful);
  }
  return {
    weeks: weeks
      .filter((w) => names.accounts.has(w.connection_id))
      .map((w) => ({
        account: names.accounts.get(w.connection_id)!,
        resetsAt: new Date(w.resets_at).toISOString(),
        used: Number(w.used),
        hoursBeforeReset: Math.max(0, Math.round((Date.parse(w.resets_at) - Date.parse(w.read_at)) / 3_600_000)),
        over: Date.parse(w.resets_at) <= now.getTime(),
      })),
    agents: [...agents.values()].map((a) => ({ ...a, usd: Math.round(a.usd * 100) / 100 })).sort((a, b) => b.usd - a.usd),
  };
}

interface ShapeAgentRow {
  id: string;
  name: string;
  description: string | null;
  task: string | null;
  secrets: Record<string, string> | null;
  accounts: string[] | null;
  google_access: string | null;
  schedule: string | null;
  reports_to: string | null;
  reports_to_agent: string | null;
}

interface ShapeRoutineRow {
  agent_id: string;
  title: string;
  kind: 'days' | 'monthly';
  weekdays: number[];
  month_day: number | null;
  hour: number;
  minute: number;
  paused: boolean;
}

interface ShapeDecisionRow {
  agent_id: string | null;
  answer: string | null;
  answer_option: string | null;
  recommended_option: string | null;
  answer_note: string | null;
  answer_text: string | null;
}

/** A decision answered against what its agent recommended: a no, another option, or the person's own words. */
export function againstItsAgent(d: ShapeDecisionRow): boolean {
  if (d.answer === null) return false;
  if (d.answer === 'no' || d.answer === 'nota') return true;
  if (d.answer_note?.trim() || d.answer_text?.trim()) return true;
  return !!d.answer_option && !!d.recommended_option && d.answer_option !== d.recommended_option;
}

/** The team's shape from its rows (agents-under-agents.md, decision 12): only the agents every member sees. */
export function shapeFrom(
  agents: ShapeAgentRow[],
  seen: Set<string>,
  people: Map<string, string>,
  routines: ShapeRoutineRow[],
  runs: Array<{ agent_id: string; runs: number; useful: number }>,
  decisions: ShapeDecisionRow[],
): AgentShape[] {
  const nameOf = new Map(agents.map((a) => [a.id, a.name]));
  return agents
    .filter((a) => seen.has(a.id))
    .map((a) => {
      const mine = decisions.filter((d) => d.agent_id === a.id);
      const ran = runs.filter((r) => r.agent_id === a.id);
      const task = a.task?.trim() ?? '';
      return {
        id: a.id,
        name: a.name,
        description: a.description,
        instructions: task ? { start: task.slice(0, INSTRUCTIONS_START), length: task.length } : null,
        // The organisation's keys it uses (settings_agent_keys), not the names it reads them under.
        keys: [...new Set(Object.values(a.secrets ?? {}))].sort(),
        accounts: a.accounts,
        google: a.google_access ?? 'off',
        timetable: a.schedule ? (describeSchedule(a.schedule) ?? a.schedule) : null,
        routines: routines
          .filter((r) => r.agent_id === a.id)
          .map((r) => ({
            title: r.title,
            when: describeWhen({ kind: r.kind, weekdays: r.weekdays as Weekday[], monthDay: r.month_day, hour: r.hour, minute: r.minute }),
            paused: r.paused,
          })),
        answersTo: a.reports_to_agent
          ? { agent: (seen.has(a.reports_to_agent) && nameOf.get(a.reports_to_agent)) || 'otro agente' }
          : a.reports_to && people.has(a.reports_to)
            ? { person: people.get(a.reports_to)! }
            : null,
        // As everything here, only the helpers every member sees: the review is read by the whole team.
        helpers: agents.filter((h) => h.reports_to_agent === a.id && seen.has(h.id)).map((h) => h.name),
        runs: ran.reduce((n, r) => n + Number(r.runs), 0),
        useful: ran.reduce((n, r) => n + Number(r.useful), 0),
        decisions: { asked: mine.length, answered: mine.filter((d) => d.answer !== null).length, against: mine.filter(againstItsAgent).length },
      };
    });
}

/** How many weeks of each subscription the review reads. */
const CREDIT_WEEKS = 4;

/** What the look at the team's shape reads from the database (service role). */
async function shapeOf(admin: SupabaseClient, orgId: string, now: Date, seen: Set<string>, people: Map<string, string>): Promise<AgentShape[]> {
  const since = new Date(now.getTime() - SHAPE_DAYS * DAY_MS);
  const [agents, routines, runs, decisions] = await Promise.all([
    admin.from('agents').select('id, name, description, task, secrets, accounts, google_access, schedule, reports_to, reports_to_agent').eq('org_id', orgId).order('created_at').then(check),
    admin.from('agent_routines').select('agent_id, title, kind, weekdays, month_day, hour, minute, paused').eq('org_id', orgId).is('duty', null).is('check_in', null).then(check),
    admin.rpc('ai_run_outcomes', { target_org: orgId, since: since.toISOString() }).then((r) => (check(r) ?? []) as Array<{ agent_id: string; runs: number; useful: number }>),
    admin
      .from('decisions')
      .select('agent_id, answer, answer_option, recommended_option, answer_note, answer_text')
      .eq('org_id', orgId)
      .not('agent_id', 'is', null)
      .gte('created_on', since.toISOString().slice(0, 10))
      // One the agent withdrew unanswered was not asked of anyone.
      .or('answer.not.is.null,closed_at.is.null')
      .order('created_on', { ascending: false })
      .limit(5000)
      .then(check),
  ]);
  return shapeFrom((agents ?? []) as ShapeAgentRow[], seen, people, (routines ?? []) as ShapeRoutineRow[], runs, (decisions ?? []) as ShapeDecisionRow[]);
}

/** The TeamStore over Supabase with the service role. */
export function supabaseTeamStore(admin: SupabaseClient): TeamStore {
  const store: TeamStore = {
    async report(orgId, now, duty) {
      const weekAgo = new Date(now.getTime() - 7 * DAY_MS).toISOString();
      const dayAgo = now.getTime() - DAY_MS;
      const [seen, agents, members, runs, decisions, accounts, proposals, strays, streaks, weeks, spend, outcomes, photos, keyList, asked, org] = await Promise.all([
        admin.rpc('agents_every_member_sees', { target_org: orgId }).then((r) => new Set(((check(r) ?? []) as unknown[]).map(String))),
        admin.from('agents').select('id, name, slug, department, runner, is_main, schedule, reports_to, reports_to_agent').eq('org_id', orgId).order('created_at').then(check),
        admin.from('memberships').select('user_id, display_name').eq('org_id', orgId).then(check),
        admin
          .from('agent_runs')
          .select('agent_id, origin, state, skip_reason, summary, started_at, nothing_why, noteworthy, pushed_code, pushed_work, decisions_opened')
          .eq('org_id', orgId)
          .gte('started_at', weekAgo)
          .order('started_at', { ascending: false })
          .limit(5000)
          .then(check),
        admin.from('decisions').select('agent_id, created_on').eq('org_id', orgId).is('answer', null).is('closed_at', null).limit(2000).then(check),
        admin.from('connections').select('id, provider, hint, label, status, status_reason, limits, position').eq('org_id', orgId).eq('kind', 'ai').eq('for_agents', true).order('position').then(check),
        store.proposals(orgId, new Date(now.getTime() - NO_AGAIN_DAYS * DAY_MS)),
        admin.from('stray_jobs').select('identity, slug, last_seen_at, times').eq('org_id', orgId).gte('last_seen_at', weekAgo).order('last_seen_at', { ascending: false }).then(check),
        admin.rpc('autonomy_streaks', { target_org: orgId, streak: AUTONOMY_STREAK }).then((r) => (check(r) ?? []) as StreakRow[]),
        admin.rpc('ai_credit_weeks', { target_org: orgId, since: new Date(now.getTime() - CREDIT_WEEKS * 7 * DAY_MS).toISOString() }).then((r) => (check(r) ?? []) as WeekRow[]),
        admin.rpc('ai_credit_spend', { target_org: orgId, since: weekAgo }).then((r) => (check(r) ?? []) as OutcomeRow[]),
        admin.rpc('ai_run_outcomes', { target_org: orgId, since: weekAgo }).then((r) => (check(r) ?? []) as RunsRow[]),
        admin.from('agent_photos').select('agent_id, drawn_blocks, drawn_proposal, updated_at').eq('org_id', orgId).then(check),
        admin.from('record_files').select('path').eq('org_id', orgId).eq('path', KEY_KNOWLEDGE_PATH).limit(1).then(check),
        admin
          .from('record_questions')
          .select('agent_id, missing, created_at')
          .eq('org_id', orgId)
          .not('missing', 'is', null)
          .gte('created_at', weekAgo)
          .order('created_at', { ascending: false })
          .limit(UNANSWERED_MAX * 3)
          .then(check),
        admin.from('organizations').select('runs_between_answers').eq('id', orgId).single().then(check),
      ]);
      const strayRows = (strays ?? []) as Array<{ identity: string; slug: string | null; last_seen_at: string; times: number }>;
      // A stray imported since is no longer one: the accounts an agent row now names, in any organisation.
      const known = strayRows.length ? check(await admin.from('agents').select('job_identity').in('job_identity', strayRows.map((x) => x.identity))) : [];
      const named = new Set(((known ?? []) as Array<{ job_identity: string }>).map((a) => a.job_identity.toLowerCase()));
      const slugs = new Set(((agents ?? []) as Array<{ slug: string | null }>).map((a) => a.slug).filter(Boolean));
      const names = new Map(((members ?? []) as Array<{ user_id: string; display_name: string }>).map((m) => [m.user_id, m.display_name]));
      const allRuns = (runs ?? []) as RunRow[];
      const waiting = (decisions ?? []) as Array<{ agent_id: string | null; created_on: string }>;
      const widgetsOf = new Map(((photos ?? []) as Array<PhotoState & { agent_id: string }>).map((p) => [p.agent_id, widgetsNow(p)]));
      const agentNames = new Map(((agents ?? []) as Array<{ id: string; name: string }>).map((a) => [a.id, a.name]));
      const health = ((agents ?? []) as Array<{ id: string; name: string; department: string; runner: string; is_main: boolean; schedule: string | null; reports_to: string | null; reports_to_agent?: string | null }>)
        .filter((a) => seen.has(a.id))
        .map((a): AgentHealth => {
          const mine = allRuns.filter((r) => r.agent_id === a.id);
          const day = mine.filter((r) => new Date(r.started_at).getTime() >= dayAgo);
          const ran = mine.filter((r) => r.state !== 'skipped');
          const theirs = waiting.filter((d) => d.agent_id === a.id);
          const oldest = theirs.reduce<number | null>((max, d) => {
            const days = Math.floor((now.getTime() - new Date(`${d.created_on}T00:00:00Z`).getTime()) / DAY_MS);
            return max === null || days > max ? days : max;
          }, null);
          const widgets = widgetsOf.get(a.id) ?? null;
          const need = widgetNeed(widgets, now);
          const skippedWhy: Record<string, number> = {};
          for (const r of mine) if (r.state === 'skipped' && r.skip_reason) skippedWhy[r.skip_reason] = (skippedWhy[r.skip_reason] ?? 0) + 1;
          return {
            id: a.id,
            name: a.name,
            department: a.department,
            runs: a.runner === 'chat' ? 'chat_only' : a.runner === 'ordago_job' ? 'old_system' : 'own_runner',
            timetable: a.schedule ? (describeSchedule(a.schedule) ?? a.schedule) : null,
            // A helper answers to its boss, by name (agents-under-agents.md); else the person.
            answersTo: a.reports_to_agent
              ? (((agents ?? []) as Array<{ id: string; name: string }>).find((b) => b.id === a.reports_to_agent)?.name ?? null)
              : a.reports_to
                ? (names.get(a.reports_to) ?? null)
                : null,
            lastRunAt: ran[0]?.started_at ?? null,
            day: tally(day),
            week: tally(mine),
            failures: mine
              .filter((r) => r.state === 'failed')
              .slice(0, 3)
              .map((r) => ({ at: r.started_at, said: (r.summary ?? '').slice(0, 300) })),
            skippedWhy,
            daySkippedWhy: day.filter((r) => r.state === 'skipped').map((r) => r.skip_reason ?? 'unknown'),
            idle: !!a.schedule && firedBetween(a.schedule, new Date(weekAgo), now) && ran.length === 0,
            withoutWork: org?.runs_between_answers === true ? withoutWork(mine) : null,
            decisionsWaiting: theirs.length,
            oldestWaitingDays: oldest,
            earned: earnedSteps(streaks, a.id, proposals),
            widgets,
            // Old numbers are a runner agent's fault only if it ran. One that answers in chat leaves no run, and the main
            // agent keeps its own in this very review: theirs are old all the same.
            // Widgets without their own look are the agent's to fix in its next run, not news for people (widget-look.md).
            widgetsNeed: need === 'unstyled' || (need === 'out_of_date' && !ran.length && a.runner !== 'chat' && !a.is_main) ? null : need,
          };
        });
      const accountRows = (accounts ?? []) as Array<{ id: string; provider: string; hint: string; label: string | null; status: string; status_reason: string | null; limits: unknown }>;
      const shape = duty === 'team_shape' ? await shapeOf(admin, orgId, now, seen, names) : undefined;
      const accountName = (c: { provider: string; hint: string; label: string | null }) => c.label ?? `${c.provider} (${c.hint})`;
      return {
        agents: health,
        ...(shape ? { shape } : {}),
        strays: strayRows
          .filter((x) => !named.has(x.identity))
          .map((x) => ({ slug: x.slug, alreadyInGhostaff: !!x.slug && slugs.has(x.slug), account: x.identity, lastSeenAt: x.last_seen_at, times: x.times })),
        aiAccounts: accountRows.map((c) => ({
          name: accountName(c),
          status: c.status,
          why: c.status_reason,
          limits: c.limits ?? null,
        })),
        proposals,
        knowledge: {
          listed: ((keyList ?? []) as unknown[]).length > 0,
          unanswered: ((asked ?? []) as Array<{ agent_id: string; missing: string; created_at: string }>)
            .filter((q) => seen.has(q.agent_id))
            .slice(0, UNANSWERED_MAX)
            .map((q) => ({ at: q.created_at, agent: agentNames.get(q.agent_id) ?? '', missing: q.missing })),
        },
        credit: creditFrom(
          weeks,
          spend,
          outcomes,
          { accounts: new Map(accountRows.map((c) => [c.id, accountName(c)])), agents: new Map(health.map((a) => [a.id, a.name])) },
          now,
        ),
      };
    },
    async proposals(orgId, since) {
      const rows = check(await admin.rpc('team_review_proposals', { target_org: orgId, since: since.toISOString() })) as Array<{
        tool: string;
        input: Record<string, unknown>;
        label: string;
        status: PastProposal['status'];
        created_at: string;
        decided_at: string | null;
      }> | null;
      return (rows ?? []).map((p) => ({ tool: p.tool, input: p.input, label: p.label, status: p.status, createdAt: p.created_at, decidedAt: p.decided_at }));
    },
  };
  return store;
}
