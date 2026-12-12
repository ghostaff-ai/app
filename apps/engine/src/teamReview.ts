// Dirección looks after the team (docs/plans/ongoing/agent-sheet.md, slice 3). Every main agent has two
// routines that are the organisation's (`agent_routines.duty`): a short daily check and a weekly look at the
// team's shape. When one fires, the engine reads how each agent is doing from the database (its runs, what
// failed, the fires its timetable skipped, the decisions waiting for a person, who it answers to) and the
// state of the organisation's AI accounts, and gives that to Dirección in its chat. It proposes with the
// settings tools, in the members-only view of a turn nobody asked for (agent-settings.md, decision 8), so its
// cards reach the owners' Decisiones.
//
// The engine keeps the promises, not the prompt: a quiet day costs no turn at all (worthADailyTurn); at most
// TEAM_PROPOSALS_PER_WEEK proposals a week between both reviews; and a proposal an owner said no to is never
// made again as it was within NO_AGAIN_DAYS (proposalRefusal). The memory is the reviews' own action cards
// (team_review_proposals): what each proposed and what became of it, kept where approving writes it.

import { describeSchedule, type TeamDuty } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { firedBetween } from './runner';
import { sameState } from './settings';

/** At most this many proposals a week between both reviews (agent-sheet.md, decision 6). */
export const TEAM_PROPOSALS_PER_WEEK = 2;

/** A proposal said no to is not made again, as it was, for this long: after it, enough has changed to ask again. */
export const NO_AGAIN_DAYS = 60;

const DAY_MS = 86_400_000;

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
  /** Decisions of its waiting for a person, and how many days the oldest has waited. */
  decisionsWaiting: number;
  oldestWaitingDays: number | null;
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
  status: 'pending' | 'running' | 'done' | 'failed' | 'rejected';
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

export interface TeamReport {
  agents: AgentHealth[];
  /** Legacy jobs without their row seen in the last seven days; `times` counts attempts, retries included. */
  strays: StrayJob[];
  aiAccounts: AiAccountHealth[];
  /** What the reviews proposed in the last NO_AGAIN_DAYS, newest first. */
  proposals: PastProposal[];
}

/** The database as the reviews need it (service role). */
export interface TeamStore {
  report(orgId: string, now: Date): Promise<TeamReport>;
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
  if (duty === 'team_weekly' && r.agents.length <= 1) return 'no_team';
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
  const ids = Object.entries(input).filter(([k]) => k.endsWith('_id'));
  return ids.length ? Object.fromEntries(ids) : input;
}

/** Checks a review's proposal against what the reviews proposed before. */
export async function checkProposal(store: TeamStore, orgId: string, tool: string, input: Record<string, unknown>, now: Date): Promise<string | null> {
  return proposalRefusal(await store.proposals(orgId, new Date(now.getTime() - NO_AGAIN_DAYS * DAY_MS)), tool, input, now);
}

/** What both reviews say of a legacy job without its row (agent-sheet.md, slice 4). */
const STRAYS_LINE =
  'Si hay algo en old_system_without_ghostaff, nómbralo siempre: es un agente del sistema antiguo que intentó trabajar sin existir en Ghostaff, así que no arranca (o lo que hizo no lo ve nadie). Si ya está en Ghostaff (already_in_ghostaff), se pasó a otro motor y solo queda apagar su horario en el sistema antiguo: no hay que darlo de alta. Si no, lo da de alta en Ghostaff una persona del equipo técnico (org add-agents), o se apaga su horario en el sistema antiguo. times cuenta intentos, reintentos incluidos.';

const DAILY = [
  'Es tu repaso diario del equipo: te lo lanza tu horario y nadie está esperando delante.',
  'Cuenta, para quien es propietario y en pocas líneas, solo lo que pida que alguien haga algo: un fallo que se repite (y su motivo), un agente que no trabaja cuando le toca, una decisión que lleva días esperando, alguien a quien no responde nadie, una cuenta de IA que falla o se agota. Con la cifra o la fecha que lo muestra.',
  STRAYS_LINE,
];


const WEEKLY = [
  'Es tu repaso semanal del equipo: te lo lanza tu horario y nadie está esperando delante.',
  'Mira la forma del equipo: si conviene añadir, juntar o quitar un agente, darle más trabajo a uno, o cambiar a quién responde o cuándo trabaja.',
  STRAYS_LINE,
  'Un encargo va a un agente que ya existe, salvo que (a) lea texto de desconocidos (correo, comentarios, la web) y el otro guarde datos privados o actúe fuera, (b) responda de otro resultado, casi siempre ante otra persona, o (c) su oficio e instrucciones estorben al otro. Junta dos cuando leen lo mismo para las mismas personas, o cuando nadie sabe decir en una frase a cuál pedirle qué.',
];

/** What the engine tells Dirección when one of its reviews fires, after the conversation. */
export function dutyLine(duty: TeamDuty, instruction: string, report: TeamReport, stamp: string, nothingNew: string): string {
  return [
    `(Ghostaff, ${stamp}:`,
    ...(duty === 'team_daily' ? DAILY : WEEKLY),
    `Lo que te pidieron para este repaso: ${instruction}`,
    `Cómo va el equipo, leído ahora de Ghostaff (solo los agentes que ve todo el equipo; semana = últimos 7 días): ${JSON.stringify(reportForModel(report))}`,
    `Si hace falta cambiar algo, propónlo con las herramientas settings_ (mira antes settings_read): cada propuesta con su motivo en tu mensaje, como mucho ${TEAM_PROPOSALS_PER_WEEK} a la semana entre los dos repasos, y nunca una que ya rechazaron (en recent_proposals ves qué pasó con las tuyas). Lo que no sea configuración, dilo en el mensaje.`,
    `Si no hay nada que merezca la atención de una persona, contesta exactamente ${nothingNew}, sin nada más.)`,
  ].join(' ');
}

function reportForModel(r: TeamReport) {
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
    })),
    ai_accounts: r.aiAccounts,
    old_system_without_ghostaff: r.strays.map((x) => ({ agent: x.slug, already_in_ghostaff: x.alreadyInGhostaff, account: x.account, last_seen_at: x.lastSeenAt, times: x.times })),
    recent_proposals: r.proposals.map((p) => ({ label: p.label, status: p.status, proposed_on: p.createdAt.slice(0, 10), decided_on: p.decidedAt?.slice(0, 10) ?? null })),
  };
}

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

interface RunRow {
  agent_id: string;
  state: string;
  skip_reason: string | null;
  summary: string | null;
  started_at: string;
}

const tally = (runs: RunRow[]) => ({
  done: runs.filter((r) => r.state === 'done').length,
  failed: runs.filter((r) => r.state === 'failed').length,
  skipped: runs.filter((r) => r.state === 'skipped').length,
});

/** The TeamStore over Supabase with the service role. */
export function supabaseTeamStore(admin: SupabaseClient): TeamStore {
  const store: TeamStore = {
    async report(orgId, now) {
      const weekAgo = new Date(now.getTime() - 7 * DAY_MS).toISOString();
      const dayAgo = now.getTime() - DAY_MS;
      const [seen, agents, members, runs, decisions, accounts, proposals, strays] = await Promise.all([
        admin.rpc('agents_every_member_sees', { target_org: orgId }).then((r) => new Set(((check(r) ?? []) as unknown[]).map(String))),
        admin.from('agents').select('id, name, slug, department, runner, schedule, reports_to').eq('org_id', orgId).order('created_at').then(check),
        admin.from('memberships').select('user_id, display_name').eq('org_id', orgId).then(check),
        admin
          .from('agent_runs')
          .select('agent_id, state, skip_reason, summary, started_at')
          .eq('org_id', orgId)
          .gte('started_at', weekAgo)
          .order('started_at', { ascending: false })
          .limit(5000)
          .then(check),
        admin.from('decisions').select('agent_id, created_on').eq('org_id', orgId).is('answer', null).is('closed_at', null).limit(2000).then(check),
        admin.from('connections').select('provider, hint, label, status, status_reason, limits, position').eq('org_id', orgId).eq('kind', 'ai').order('position').then(check),
        store.proposals(orgId, new Date(now.getTime() - NO_AGAIN_DAYS * DAY_MS)),
        admin.from('stray_jobs').select('identity, slug, last_seen_at, times').eq('org_id', orgId).gte('last_seen_at', weekAgo).order('last_seen_at', { ascending: false }).then(check),
      ]);
      const strayRows = (strays ?? []) as Array<{ identity: string; slug: string | null; last_seen_at: string; times: number }>;
      // A stray imported since is no longer one: the accounts an agent row now names, in any organisation.
      const known = strayRows.length ? check(await admin.from('agents').select('job_identity').in('job_identity', strayRows.map((x) => x.identity))) : [];
      const named = new Set(((known ?? []) as Array<{ job_identity: string }>).map((a) => a.job_identity.toLowerCase()));
      const slugs = new Set(((agents ?? []) as Array<{ slug: string | null }>).map((a) => a.slug).filter(Boolean));
      const names = new Map(((members ?? []) as Array<{ user_id: string; display_name: string }>).map((m) => [m.user_id, m.display_name]));
      const allRuns = (runs ?? []) as RunRow[];
      const waiting = (decisions ?? []) as Array<{ agent_id: string | null; created_on: string }>;
      const health = ((agents ?? []) as Array<{ id: string; name: string; department: string; runner: string; schedule: string | null; reports_to: string | null }>)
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
          const skippedWhy: Record<string, number> = {};
          for (const r of mine) if (r.state === 'skipped' && r.skip_reason) skippedWhy[r.skip_reason] = (skippedWhy[r.skip_reason] ?? 0) + 1;
          return {
            id: a.id,
            name: a.name,
            department: a.department,
            runs: a.runner === 'chat' ? 'chat_only' : a.runner === 'ordago_job' ? 'old_system' : 'own_runner',
            timetable: a.schedule ? (describeSchedule(a.schedule) ?? a.schedule) : null,
            answersTo: a.reports_to ? (names.get(a.reports_to) ?? null) : null,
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
            decisionsWaiting: theirs.length,
            oldestWaitingDays: oldest,
          };
        });
      return {
        agents: health,
        strays: strayRows
          .filter((x) => !named.has(x.identity))
          .map((x) => ({ slug: x.slug, alreadyInGhostaff: !!x.slug && slugs.has(x.slug), account: x.identity, lastSeenAt: x.last_seen_at, times: x.times })),
        aiAccounts: ((accounts ?? []) as Array<{ provider: string; hint: string; label: string | null; status: string; status_reason: string | null; limits: unknown }>).map((c) => ({
          name: c.label ?? `${c.provider} (${c.hint})`,
          status: c.status,
          why: c.status_reason,
          limits: c.limits ?? null,
        })),
        proposals,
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
