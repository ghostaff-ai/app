// «Wake me at…»: an agent on our runner asks, at the end of a turn that waits on something outside (a CI run, a
// reply), to be started again at a time, with a note to itself (agent-wake-ups.md, step 2). The run's `esperar`
// tool keeps it in the agent's row (agents.wake_at, wake_note: one wait, a new one replaces it); the tick starts
// the run once it is due (runner.ts startWaited). A wait may also name a GitHub Actions run of one of the agent's
// repos (step 3, agents.wake_repo, wake_run): the tick looks at it each minute and starts the agent once it
// finished, the time being then the latest it waits. The agent says only what; how it is watched is the engine's.

import type { SupabaseClient } from '@supabase/supabase-js';
import { AGENT_SCHEDULE_TIMEZONE } from '@ghostaff/shared';
import { type AgentTools, step, type ToolOutcome } from './tools';
import { AGENTS_MAY_WORK, workingOrg } from './openOrgs';

/** The limits of a wait: not sooner than the tick can tell apart from now, not past a week, and a day's cap. */
export const WAIT = {
  minMinutes: 5,
  maxMinutes: 7 * 24 * 60,
  /** Wake runs of one agent per day (Madrid), so an agent that keeps asking cannot run all day. */
  maxPerDay: 24,
  noteMax: 2000,
} as const;

/** A GitHub Actions run a wait ends on: `owner/name` and the run's id. */
export interface WaitRun {
  repo: string;
  id: number;
}

/** An agent's wait as the tick sees it. */
export interface DueWait {
  agentId: string;
  /** When it is due, as the database gave it: the claim compares it as it is. With a run, the latest it waits. */
  at: string;
  note: string;
  /** The run that ends it sooner; null for a wait on time alone. */
  run: WaitRun | null;
}

/** The agents' waits, over the database with the service role. */
export interface WaitStore {
  /** Sets the agent's one wait, replacing any it had. */
  set(agentId: string, at: Date, note: string, run: WaitRun | null): Promise<void>;
  /** The waits due at `now`, the soonest first. */
  due(now: Date, limit: number): Promise<DueWait[]>;
  /** The waits on a run not yet due at `now`, whose run the tick looks at, the soonest first. */
  watched(now: Date, limit: number): Promise<DueWait[]>;
  /** Clears the wait in one statement if it is still the one seen; false when it moved or another tick took it. */
  claim(agentId: string, at: string): Promise<boolean>;
  /** Puts back a claimed wait that started nothing, unless the agent set another meanwhile. */
  restore(w: DueWait): Promise<void>;
  /** How many runs a wait started for the agent since `since`. */
  wakeRunsSince(agentId: string, since: Date): Promise<number>;
}

type WaitRow = { id: string; wake_at: string; wake_note: string; wake_repo: string | null; wake_run: number | string | null };

const asWait = (r: WaitRow): DueWait => ({
  agentId: r.id,
  at: r.wake_at,
  note: r.wake_note,
  run: r.wake_repo !== null && r.wake_run !== null ? { repo: r.wake_repo, id: Number(r.wake_run) } : null,
});

export function supabaseWaitStore(admin: SupabaseClient): WaitStore {
  return {
    async set(agentId, at, note, run) {
      const { error } = await admin
        .from('agents')
        .update({ wake_at: at.toISOString(), wake_note: note, wake_repo: run?.repo ?? null, wake_run: run?.id ?? null })
        .eq('id', agentId);
      if (error) throw error;
    },
    async due(now, limit) {
      const { data, error } = await admin
        .from('agents')
        .select(`id, wake_at, wake_note, wake_repo, wake_run, ${workingOrg('agents')}`)
        .is(...AGENTS_MAY_WORK)
        .not('wake_at', 'is', null)
        .lte('wake_at', now.toISOString())
        .order('wake_at', { ascending: true })
        .limit(limit)
        .returns<WaitRow[]>();
      if (error) throw error;
      return (data ?? []).map(asWait);
    },
    async watched(now, limit) {
      const { data, error } = await admin
        .from('agents')
        .select(`id, wake_at, wake_note, wake_repo, wake_run, ${workingOrg('agents')}`)
        .is(...AGENTS_MAY_WORK)
        .not('wake_run', 'is', null)
        .gt('wake_at', now.toISOString())
        .order('wake_at', { ascending: true })
        .limit(limit)
        .returns<WaitRow[]>();
      if (error) throw error;
      return (data ?? []).map(asWait);
    },
    async claim(agentId, at) {
      const { data, error } = await admin
        .from('agents')
        .update({ wake_at: null, wake_note: null, wake_repo: null, wake_run: null })
        .eq('id', agentId)
        .eq('wake_at', at)
        .select('id')
        .returns<{ id: string }[]>();
      if (error) throw error;
      return (data ?? []).length > 0;
    },
    async restore(w) {
      const { error } = await admin
        .from('agents')
        .update({ wake_at: w.at, wake_note: w.note, wake_repo: w.run?.repo ?? null, wake_run: w.run?.id ?? null })
        .eq('id', w.agentId)
        .is('wake_at', null);
      if (error) throw error;
    },
    async wakeRunsSince(agentId, since) {
      const { count, error } = await admin
        .from('agent_runs')
        .select('id', { count: 'exact', head: true })
        .eq('agent_id', agentId)
        .eq('origin', 'wake')
        .not('nonce_hash', 'is', null)
        .gte('started_at', since.toISOString());
      if (error) throw error;
      return count ?? 0;
    },
  };
}

export const WAIT_TOOL = 'esperar';

/** When, as an agent reads it: «el domingo 13 de diciembre a las 05:30 (hora de Madrid)». */
export function whenText(at: Date): string {
  const f = new Intl.DateTimeFormat('es-ES', { timeZone: AGENT_SCHEDULE_TIMEZONE, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return `el ${p.weekday} ${p.day} de ${p.month} a las ${p.hour}:${p.minute} (hora de Madrid)`;
}

/** A date and time with its offset or Z, as ISO 8601 writes it: without one it would mean the engine's zone. */
const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** When the call asks to be woken, and on which run of `repos` (the agent's own), or why it cannot be. */
export function wakeTime(input: unknown, now: Date, repos: readonly string[] = []): { at: Date; note: string; run: WaitRun | null } | { refused: string } {
  const { minutos, hora, nota, repo, ejecucion } = (input ?? {}) as { minutos?: unknown; hora?: unknown; nota?: unknown; repo?: unknown; ejecucion?: unknown };
  if (typeof nota !== 'string' || !nota.trim()) return { refused: 'Falta la `nota`: qué mirar cuando te despierte.' };
  if (nota.length > WAIT.noteMax) return { refused: `La \`nota\` tiene ${nota.length} caracteres; como mucho ${WAIT.noteMax}.` };
  if ((minutos === undefined) === (hora === undefined)) return { refused: 'Di cuándo con `minutos` o con `hora`, uno de los dos.' };
  let at: Date;
  if (minutos !== undefined) {
    if (typeof minutos !== 'number' || !Number.isInteger(minutos)) return { refused: '`minutos` es un número entero.' };
    at = new Date(now.getTime() + minutos * 60_000);
  } else {
    if (typeof hora !== 'string' || !ZONED.test(hora) || Number.isNaN(Date.parse(hora)))
      return { refused: '`hora` es una fecha y hora con su zona, como 2026-12-14T09:00:00+01:00.' };
    at = new Date(hora);
  }
  const minutes = (at.getTime() - now.getTime()) / 60_000;
  if (!Number.isFinite(minutes) || minutes < WAIT.minMinutes || minutes > WAIT.maxMinutes)
    return { refused: `Puedo despertarte entre ${WAIT.minMinutes} minutos y 7 días desde ahora.` };
  if (repo == null && ejecucion == null) return { at, note: nota.trim(), run: null };
  if (typeof ejecucion !== 'number' || !Number.isSafeInteger(ejecucion) || ejecucion <= 0)
    return { refused: '`ejecucion` es el número de la ejecución de GitHub Actions, el que va tras /actions/runs/ en su dirección.' };
  const own = typeof repo === 'string' ? repos.find((r) => r.toLowerCase() === repo.trim().toLowerCase()) : undefined;
  if (!own)
    return {
      refused: repos.length
        ? `\`repo\` es uno de tus repos: ${repos.map((r) => `\`${r}\``).join(', ')}.`
        : 'No tienes repos de GitHub en tu ficha: solo puedo despertarte a una hora.',
    };
  return { at, note: nota.trim(), run: { repo: own, id: ejecucion } };
}

/** The run's `esperar` tool, for its agent and its repos. It changes nothing outside Ghostaff, so a run may call it. */
export function waitTools(store: WaitStore, agentId: string, repos: readonly string[], now: () => Date, dayStart: (now: Date) => Date): AgentTools {
  return {
    specs: [
      {
        name: WAIT_TOOL,
        description:
          'Pide que Ghostaff te vuelva a lanzar a una hora, fuera de tu horario, para seguir con algo que acaba fuera de tu turno ' +
          '(una CI, unas pruebas, una respuesta de fuera): no esperes dentro del turno, llama a esta herramienta y acaba. ' +
          `Di cuándo con \`minutos\` desde ahora (de ${WAIT.minMinutes} a ${WAIT.maxMinutes}) o con \`hora\` (fecha y hora con su zona, como 2026-12-14T09:00:00+01:00), ` +
          'y en `nota` qué tendrás que mirar entonces: es lo que leerás al despertar. ' +
          'Si esperas a una ejecución de GitHub Actions de uno de tus repos, di también `repo` y `ejecucion` (su número): te lanzaré en cuanto termine, ' +
          'y la hora es entonces lo más que esperas si no termina. Tienes una sola espera: una nueva sustituye a la anterior. ' +
          `Como mucho ${WAIT.maxPerDay} despertares al día; tu horario sigue como estaba.`,
        input_schema: {
          type: 'object',
          properties: {
            minutos: { type: 'integer', minimum: WAIT.minMinutes, maximum: WAIT.maxMinutes, description: 'Dentro de cuántos minutos.' },
            hora: { type: 'string', description: 'A qué hora, con su zona: 2026-12-14T09:00:00+01:00.' },
            nota: { type: 'string', maxLength: WAIT.noteMax, description: 'Qué mirar al despertar, para ti.' },
            repo: { type: 'string', description: 'Con `ejecucion`: el repo de la ejecución, uno de los tuyos (dueño/nombre).' },
            ejecucion: { type: 'integer', minimum: 1, description: 'Con `repo`: el número de la ejecución de GitHub Actions a la que esperas.' },
          },
          required: ['nota'],
        },
      },
    ],
    accounts: [],
    stepFor: () => step('Programando cuándo seguir', 'calendar'),
    writes: () => false,
    actionFor: (name) => name,
    run: async (name, input): Promise<ToolOutcome> => {
      if (name !== WAIT_TOOL) return { content: `No existe la herramienta ${name}.`, isError: true };
      const t = now();
      const asked = wakeTime(input, t, repos);
      if ('refused' in asked) return { content: asked.refused, isError: true };
      if ((await store.wakeRunsSince(agentId, dayStart(t))) >= WAIT.maxPerDay)
        return { content: `Hoy ya te he despertado ${WAIT.maxPerDay} veces, lo más que puedo: te lanzará tu horario.`, isError: true };
      await store.set(agentId, asked.at, asked.note, asked.run);
      const when = asked.run
        ? `en cuanto termine la ejecución ${asked.run.id} de ${asked.run.repo}, o ${whenText(asked.at)} si no ha terminado`
        : whenText(asked.at);
      return { content: `Te volveré a lanzar ${when}, con tu nota. Si ya habías pedido otra espera, esta la sustituye.`, isError: false };
    },
  };
}

/** What a wake run is told in its note (composePrompt `woken`): how its wait ended first, when it named a run. */
export function wakeBrief(w: DueWait, conclusion: string | null): string {
  if (!w.run) return w.note;
  const head =
    conclusion !== null
      ? `[Ghostaff: la ejecución ${w.run.id} de ${w.run.repo} ha terminado, con resultado \`${conclusion}\`.]`
      : `[Ghostaff: ha llegado la hora que pusiste sin que viera terminar la ejecución ${w.run.id} de ${w.run.repo}.]`;
  return `${head}\n\n${w.note}`;
}
