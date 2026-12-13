// «Wake me at…»: an agent on our runner asks, at the end of a turn that waits on something outside (a CI run, a
// reply), to be started again at a time, with a note to itself (agent-wake-ups.md, step 2). The run's `esperar`
// tool keeps it in the agent's row (agents.wake_at, wake_note: one wait, a new one replaces it); the tick starts
// the run once it is due (runner.ts startWaited). The agent says only when; how it is watched is the engine's.

import type { SupabaseClient } from '@supabase/supabase-js';
import { AGENT_SCHEDULE_TIMEZONE } from '@ghostaff/shared';
import type { AgentTools, ToolOutcome } from './tools';

/** The limits of a wait: not sooner than the tick can tell apart from now, not past a week, and a day's cap. */
export const WAIT = {
  minMinutes: 5,
  maxMinutes: 7 * 24 * 60,
  /** Wake runs of one agent per day (Madrid), so an agent that keeps asking cannot run all day. */
  maxPerDay: 24,
  noteMax: 2000,
} as const;

/** An agent's wait as the tick sees it. */
export interface DueWait {
  agentId: string;
  /** When it is due, as the database gave it: the claim compares it as it is. */
  at: string;
  note: string;
}

/** The agents' waits, over the database with the service role. */
export interface WaitStore {
  /** Sets the agent's one wait, replacing any it had. */
  set(agentId: string, at: Date, note: string): Promise<void>;
  /** The waits due at `now`, the soonest first. */
  due(now: Date, limit: number): Promise<DueWait[]>;
  /** Clears the wait in one statement if it is still the one seen; false when it moved or another tick took it. */
  claim(agentId: string, at: string): Promise<boolean>;
  /** Puts back a claimed wait that started nothing, unless the agent set another meanwhile. */
  restore(w: DueWait): Promise<void>;
  /** How many runs a wait started for the agent since `since`. */
  wakeRunsSince(agentId: string, since: Date): Promise<number>;
}

export function supabaseWaitStore(admin: SupabaseClient): WaitStore {
  return {
    async set(agentId, at, note) {
      const { error } = await admin.from('agents').update({ wake_at: at.toISOString(), wake_note: note }).eq('id', agentId);
      if (error) throw error;
    },
    async due(now, limit) {
      const { data, error } = await admin
        .from('agents')
        .select('id, wake_at, wake_note')
        .not('wake_at', 'is', null)
        .lte('wake_at', now.toISOString())
        .order('wake_at', { ascending: true })
        .limit(limit)
        .returns<{ id: string; wake_at: string; wake_note: string }[]>();
      if (error) throw error;
      return (data ?? []).map((r) => ({ agentId: r.id, at: r.wake_at, note: r.wake_note }));
    },
    async claim(agentId, at) {
      const { data, error } = await admin
        .from('agents')
        .update({ wake_at: null, wake_note: null })
        .eq('id', agentId)
        .eq('wake_at', at)
        .select('id')
        .returns<{ id: string }[]>();
      if (error) throw error;
      return (data ?? []).length > 0;
    },
    async restore(w) {
      const { error } = await admin.from('agents').update({ wake_at: w.at, wake_note: w.note }).eq('id', w.agentId).is('wake_at', null);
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

/** When the call asks to be woken, or why it cannot be. */
export function wakeTime(input: unknown, now: Date): { at: Date; note: string } | { refused: string } {
  const { minutos, hora, nota } = (input ?? {}) as { minutos?: unknown; hora?: unknown; nota?: unknown };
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
  return { at, note: nota.trim() };
}

/** The run's `esperar` tool, for its agent. It changes nothing outside Ghostaff, so a run may call it. */
export function waitTools(store: WaitStore, agentId: string, now: () => Date, dayStart: (now: Date) => Date): AgentTools {
  return {
    specs: [
      {
        name: WAIT_TOOL,
        description:
          'Pide que Ghostaff te vuelva a lanzar a una hora, fuera de tu horario, para seguir con algo que acaba fuera de tu turno ' +
          '(una CI, unas pruebas, una respuesta de fuera): no esperes dentro del turno, llama a esta herramienta y acaba. ' +
          `Di cuándo con \`minutos\` desde ahora (de ${WAIT.minMinutes} a ${WAIT.maxMinutes}) o con \`hora\` (fecha y hora con su zona, como 2026-12-14T09:00:00+01:00), ` +
          'y en `nota` qué tendrás que mirar entonces: es lo que leerás al despertar. Tienes una sola espera: una nueva sustituye a la anterior. ' +
          `Como mucho ${WAIT.maxPerDay} despertares al día; tu horario sigue como estaba.`,
        input_schema: {
          type: 'object',
          properties: {
            minutos: { type: 'integer', minimum: WAIT.minMinutes, maximum: WAIT.maxMinutes, description: 'Dentro de cuántos minutos.' },
            hora: { type: 'string', description: 'A qué hora, con su zona: 2026-12-14T09:00:00+01:00.' },
            nota: { type: 'string', maxLength: WAIT.noteMax, description: 'Qué mirar al despertar, para ti.' },
          },
          required: ['nota'],
        },
      },
    ],
    accounts: [],
    stepFor: () => 'Programando cuándo seguir',
    writes: () => false,
    actionFor: (name) => name,
    run: async (name, input): Promise<ToolOutcome> => {
      if (name !== WAIT_TOOL) return { content: `No existe la herramienta ${name}.`, isError: true };
      const t = now();
      const asked = wakeTime(input, t);
      if ('refused' in asked) return { content: asked.refused, isError: true };
      if ((await store.wakeRunsSince(agentId, dayStart(t))) >= WAIT.maxPerDay)
        return { content: `Hoy ya te he despertado ${WAIT.maxPerDay} veces, lo más que puedo: te lanzará tu horario.`, isError: true };
      await store.set(agentId, asked.at, asked.note);
      return { content: `Te volveré a lanzar ${whenText(asked.at)}, con tu nota. Si ya habías pedido otra espera, esta la sustituye.`, isError: false };
    },
  };
}
