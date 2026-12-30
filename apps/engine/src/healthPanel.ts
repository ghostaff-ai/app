// A day of a person's band as their agent's panel (docs/plans/ongoing/wearables.md, Panel): read from the kept health,
// worked out by shared/health/panel.ts and written into the agent's record as that day's panel (photo.ts). The model
// says which day, and hears whether it was saved; it never copies a number.

import { type Activity, detectActivities, effort, type NightStages, type PanelSession, RECOVERY_WINDOW, type Sex, healthPanel, veepooStages } from '@ghostaff/shared/health';
import type { HealthReadStore } from './healthTools';
import { addDays, blocksOf, dayOf, KIND_WORDS, keptOf, nightOf, recoveryOf, sourceDays, whoOf, type WorkoutStore } from './healthTraining';
import { log, nameOnly } from './log';
import { type AgentTools, step, ToolError, WORKING } from './tools';

export const HEALTH_PANEL = 'health_panel';

/** Days of effort drawn: each one reads its day's blocks. */
const EFFORT_DAYS = 14;
const MAX_NIGHTS = 20;
const MAX_KEPT = 500;
/** Minutes the drawn stages may be from the night's own total: past it the night had more than one stretch. */
const SAME_NIGHT = 5;

export type PanelBlocks = Record<string, unknown>[];
/** The panel of the day the model asked for (ChatDeps `healthPanel`). Throws ToolError, saying why, when there is none. */
export type HealthPanelSource = (orgId: string, args: Record<string, unknown>) => Promise<{ day: string; blocks: PanelBlocks }>;

async function stagesOf(store: HealthReadStore, orgId: string, day: string, slept: number | undefined): Promise<NightStages | null> {
  if (slept === undefined) return null;
  const rows = await store.events(orgId, 'sleep', `${addDays(day, -2)}T00:00:00Z`, `${addDays(day, 1)}T00:00:00Z`, MAX_NIGHTS);
  for (const { provider, record } of rows) {
    if (provider !== 'veepoo' || record.payload.date !== day) continue;
    const stages = veepooStages(record.payload);
    const asleep = stages?.spans.filter((s) => s.stage !== 'Despierto').reduce((sum, s) => sum + s.minutes, 0) ?? 0;
    if (stages && Math.abs(asleep - slept) <= SAME_NIGHT) return stages;
  }
  return null;
}

export function healthPanelSource({ store, workouts }: { store: HealthReadStore; workouts: WorkoutStore }): HealthPanelSource {
  return async (orgId, args) => {
    if (!(await store.mayRead(orgId))) throw new ToolError('Este espacio ya no puede leer datos de salud.');
    const day = dayOf(args.day, 'day');
    const { maxHr, sex } = whoOf(args);
    const days = await sourceDays(store, orgId, addDays(day, -RECOVERY_WINDOW), day);
    // Days whose data isn't the person's count nowhere: not in a line, nor in what is usual for them.
    const skip = args.skip_days ?? [];
    if (!Array.isArray(skip)) throw new ToolError('`skip_days` tiene que ser una lista de fechas.');
    for (const d of skip) days.delete(dayOf(d, 'skip_days'));
    const today = days.get(day);
    if (!today) throw new ToolError(`No hay datos de salud del ${day}: la pulsera no se ha sincronizado o no se llevaba puesta. No he guardado nada.`);

    const recent = [...days.keys()].filter((d) => d > addDays(day, -EFFORT_DAYS) && d <= day);
    const read = new Map(await Promise.all(recent.map(async (d) => [d, await blocksOf(store, orgId, d)] as const)));
    const efforts = new Map<string, number>();
    if (maxHr !== null && sex) {
      for (const [d, blocks] of read) {
        const restingHr = days.get(d)?.get('resting_hr_bpm');
        if (restingHr !== undefined) efforts.set(d, effort(blocks, { restingHr, maxHr, sex: sex as Sex }));
      }
    }
    const [stages, keptRows] = await Promise.all([
      stagesOf(store, orgId, day, today.get('sleep_minutes')),
      workouts.kept(orgId, addDays(`${day.slice(0, 7)}-01`, -1), day, MAX_KEPT),
    ]);
    const kept = keptRows.map(keptOf);
    const detected = detectActivities(read.get(day) ?? []).filter((a: Activity) => {
      const end = a.end === '24:00' ? `${addDays(day, 1)} 00:00` : `${day} ${a.end}`;
      return !kept.some((k) => k.start < end && `${day} ${a.start}` < k.end);
    });
    const sessions: PanelSession[] = [
      ...kept.filter((k) => k.day === day).map((k) => ({ sport: k.sport, when: `${k.start.slice(11)}–${k.end.slice(11)}`, minutes: k.minutes, detected: false })),
      ...detected.map((a) => ({ sport: KIND_WORDS[a.kind], when: `${a.start}–${a.end}`, minutes: a.minutes, detected: true })),
    ].sort((a, b) => a.when.localeCompare(b.when));
    const month = new Map<string, number>();
    for (const k of kept) if (k.day.slice(0, 7) === day.slice(0, 7)) month.set(k.sport, (month.get(k.sport) ?? 0) + k.minutes);

    const { recovered, before } = recoveryOf(days, day);
    const blocks = healthPanel({
      day,
      days,
      blocks: read.get(day) ?? [],
      stages,
      effort: efforts,
      noEffort: maxHr === null || !sex ? 'falta tu pulso máx.' : 'falta la noche',
      recovery: nightOf(today) ? recovered : null,
      nightsBefore: before.length,
      sessions,
      month: [...month].map(([sport, minutes]) => ({ sport, minutes })),
    });
    return { day, blocks };
  };
}

/** `health_panel`, for an agent with a photo in a space that may read its health. `save` writes the day's file. */
export function healthPanelTools(source: HealthPanelSource, save: (day: string, blocks: PanelBlocks) => Promise<string>, orgId: string): AgentTools {
  return {
    specs: [
      {
        name: HEALTH_PANEL,
        description:
          'Calcula y guarda el panel de salud de un día en tu ficha: resumen con anillos, sueño y sus fases, de qué sale la recuperación, pulso, deporte y tendencias. ' +
          'Lo calcula Ghostaff con los datos guardados y lo que falta sale como «—»: no escribas tú ese panel ni copies sus cifras. ' +
          'Guárdalo cada mañana para hoy y otra vez para ayer, que ya está completo, y después de guardar o borrar un entrenamiento, para su día. Pasa max_hr y sex como en health_day.',
        input_schema: {
          type: 'object',
          properties: {
            day: { type: 'string', description: 'El día, AAAA-MM-DD.' },
            max_hr: { type: 'number', description: 'Su pulso máximo, en pulsaciones por minuto.' },
            sex: { type: 'string', enum: ['hombre', 'mujer'], description: 'Para la fórmula del esfuerzo.' },
            skip_days: { type: 'array', items: { type: 'string' }, description: 'Los días que la persona dice que no son datos suyos (no llevaba la pulsera), AAAA-MM-DD: no cuentan en nada.' },
          },
          required: ['day'],
        },
      },
    ],
    accounts: [],
    stepFor: (name) => (name === HEALTH_PANEL ? step('Preparando el panel de salud', 'files') : WORKING),
    // Only Ghostaff changes: no approval card, as with its photo.
    writes: (name) => name !== HEALTH_PANEL,
    actionFor: (name) => name,
    async run(name, input) {
      if (name !== HEALTH_PANEL) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      try {
        const { day, blocks } = await source(orgId, input as Record<string, unknown>);
        return { content: await save(day, blocks), isError: false };
      } catch (e) {
        if (e instanceof ToolError) return { content: e.message, isError: true };
        log.error('engine.health.panel.failed', { error: nameOnly(e) });
        return { content: 'No he podido guardar el panel ahora. Dilo tal cual y no digas que está guardado.', isError: true };
      }
    },
  };
}
