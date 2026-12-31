// The agents' tools over a band's training and nights (docs/plans/ongoing/wearables.md, Training):
//
// - health_day: a day's sleep, resting pulse, and our estimates of effort and recovery, with what is missing.
// - health_activities: the sessions the band's blocks show and the workouts kept, with the totals by sport.
// - health_workout_save / health_workout_delete: the workouts a person confirms, corrects or tells their agent.
// - health_awake_save / health_awake_delete: when a person says they were awake in a night the band has as sleep.
//
// The numbers are worked out here, never by the model. Saving asks for no approval, as the agent's memory and photo
// don't: it stays inside the person's own history, they asked for it in the chat, and it can be deleted.

import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  type Activity, detectActivities, EFFORT_MAX, effort, type HealthRecord, MANUAL_PROVIDER, manualDailyMetrics, minuteOfDay, type Night,
  RECOVERY_MIN_NIGHTS, RECOVERY_WINDOW, recovery, saidAwake, sessionStats, type Sex, type TrainingBlock, veepooDailyMetrics, veepooNight, veepooNightStages,
} from '@ghostaff/shared/health';
import { madridDayStart } from './context';
import { validDay } from './finance';
import { type HealthIngestStore, METRIC_KINDS } from './healthIngest';
import type { HealthReadStore } from './healthTools';
import { ToolError, type ToolSpec } from './tools';

/** The longest range one health_activities call reads: a month's blocks are read a day at a time. */
export const MAX_ACTIVITY_DAYS = 31;
const MAX_BLOCKS = 3000;
const MAX_KEPT = 500;
const MANUAL_ACCOUNT = 'workouts';
const CONSENT_VERSION = 'workout-log-v1';
const DAY_MS = 86_400_000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Where kept workouts go: the bands' own store, whose writes are idempotent, and deleting one. */
export interface WorkoutStore extends HealthIngestStore {
  /** The kept workouts of these local days. */
  kept(orgId: string, from: string, to: string, max: number): Promise<HealthRecord[]>;
  /** Deletes one kept workout, or one time awake; its local day, or null when there is none with that id. */
  remove(orgId: string, kind: 'workout' | 'awake', externalId: string): Promise<{ sourceId: string; day: string } | null>;
}

export interface TrainingDeps {
  store: HealthReadStore;
  workouts: WorkoutStore;
}

export const TRAINING_SPECS: ToolSpec[] = [
  {
    name: 'health_day',
    description:
      'El resumen de salud de un día, ya calculado: sueño y fases, pulso en reposo, esfuerzo (0 a 21) y recuperación (0 a 100, 50 es una noche normal suya). ' +
      'Esfuerzo y recuperación son estimaciones de Ghostaff, no las de WHOOP: dilo así. Lo que no se puede calcular viene como «faltan datos», con el porqué: no lo rellenes. ' +
      'Para el esfuerzo hacen falta su pulso máximo (medido, o 208 − 0,7 × edad) y su sexo, que cambia la fórmula: si no los sabes, pregúntaselos una vez y guárdalos en tu memoria.',
    input_schema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: 'El día, AAAA-MM-DD. El sueño es el de la noche que acaba ese día.' },
        max_hr: { type: 'number', description: 'Su pulso máximo, en pulsaciones por minuto.' },
        sex: { type: 'string', enum: ['hombre', 'mujer'], description: 'Para la fórmula del esfuerzo.' },
      },
      required: ['day'],
    },
  },
  {
    name: 'health_activities',
    description:
      `Las sesiones de deporte de un día a otro (como mucho ${MAX_ACTIVITY_DAYS} días): las guardadas, con su id y los totales por deporte, y las que se ven en los datos de la pulsera y aún no están guardadas. ` +
      'Las detectadas son propuestas: carrera y caminata salen de los pasos, «actividad» de un pulso alto sin pasos. Pregunta qué fue antes de guardarla. La pulsera no ve bien las pesas ni las sesiones de menos de 10 minutos.',
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Primer día, AAAA-MM-DD.' },
        to: { type: 'string', description: 'Último día, AAAA-MM-DD (incluido).' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'health_workout_save',
    description:
      'Guarda un entrenamiento cuando la persona lo confirma, lo corrige o te lo cuenta. Los pasos y el pulso los pone Ghostaff con los datos de la pulsera; la distancia también, si no la dices. ' +
      'Con el mismo día y la misma hora de inicio sustituye al que hubiera: así se corrige. Nunca guardes uno que la persona no haya confirmado.',
    input_schema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: 'El día en que empezó, AAAA-MM-DD.' },
        start: { type: 'string', description: 'Hora de inicio, HH:MM.' },
        end: { type: 'string', description: 'Hora de fin, HH:MM. Si es antes que la de inicio, es del día siguiente.' },
        sport: { type: 'string', description: 'El deporte, en minúsculas y siempre con el mismo nombre: carrera, fútbol, pesas…' },
        distance_m: { type: 'number', description: 'Los metros, solo si la persona los dice.' },
        note: { type: 'string', description: 'Lo que cuente de la sesión, hasta 500 caracteres.' },
      },
      required: ['day', 'start', 'end', 'sport'],
    },
  },
  {
    name: 'health_workout_delete',
    description: 'Borra un entrenamiento guardado, por su id (sale en health_activities). Solo cuando la persona lo pida.',
    input_schema: { type: 'object', properties: { id: { type: 'string', description: 'El id del entrenamiento.' } }, required: ['id'] },
  },
  {
    name: 'health_awake_save',
    description:
      'Corrige una noche cuando la persona te dice que estuvo despierta un rato que la pulsera cuenta como sueño, o que se durmió más tarde o se despertó antes. ' +
      'Ese rato pasa a despierto en sus horas de sueño, sus fases y su recuperación; lo que midió la pulsera no se borra. Después guarda otra vez el panel de ese día. ' +
      'Con la misma hora de inicio sustituye al que hubiera. Solo con horas que haya dicho la persona, aunque sean aproximadas: nunca las deduzcas del pulso ni del movimiento.',
    input_schema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: 'El día en que acaba la noche, AAAA-MM-DD.' },
        start: { type: 'string', description: 'Desde qué hora estuvo despierta, HH:MM.' },
        end: { type: 'string', description: 'Hasta qué hora, HH:MM.' },
      },
      required: ['day', 'start', 'end'],
    },
  },
  {
    name: 'health_awake_delete',
    description: 'Quita un rato despierto que la persona contó, por su id (sale en health_day), y la noche vuelve a como estaba. Solo cuando la persona lo pida.',
    input_schema: { type: 'object', properties: { id: { type: 'string', description: 'El id del rato.' } }, required: ['id'] },
  },
];

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export function dayOf(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !validDay(raw)) throw new ToolError(`\`${field}\` tiene que ser una fecha AAAA-MM-DD.`);
  return raw;
}

function timeOf(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !TIME.test(raw)) throw new ToolError(`\`${field}\` tiene que ser una hora HH:MM.`);
  return raw;
}

/** The day's blocks of the band that has most of them: two bands on one day are never mixed. */
export async function blocksOf(store: HealthReadStore, orgId: string, day: string): Promise<TrainingBlock[]> {
  const bySource = new Map<string, TrainingBlock[]>();
  for (const { sourceId, time, hr, steps, distance } of await store.samples(orgId, day, MAX_BLOCKS)) {
    bySource.set(sourceId, [...(bySource.get(sourceId) ?? []), { time, hr: hr || null, steps, distance }]);
  }
  return [...bySource.values()].reduce((a, b) => (b.length > a.length ? b : a), []);
}

const hours = (minutes: number) => `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`;
const km = (metres: number) => `${(metres / 1000).toFixed(2).replace('.', ',')} km`;

/** The person's highest pulse and sex, for the effort, as a tool is given them; null when not said. */
export function whoOf(args: Record<string, unknown>): { maxHr: number | null; sex: Sex | null } {
  const maxHr = args.max_hr;
  if (maxHr !== undefined && !(typeof maxHr === 'number' && maxHr >= 120 && maxHr <= 230)) throw new ToolError('`max_hr` tiene que ser un número entre 120 y 230.');
  if (args.sex !== undefined && args.sex !== 'hombre' && args.sex !== 'mujer') throw new ToolError('`sex` tiene que ser hombre o mujer.');
  return { maxHr: maxHr ?? null, sex: args.sex === 'hombre' ? 'male' : args.sex === 'mujer' ? 'female' : null };
}

type Days = Map<string, Map<string, number>>;

/** Each day's metrics of one band, and which band: the one with the last day's night (or steps): another band's normal is not this one's. */
export async function sourceDays(store: HealthReadStore, orgId: string, from: string, day: string): Promise<{ source: string | undefined; days: Days }> {
  const rows = await store.metrics(orgId, from, day, null, 10_000);
  const source = rows.find((r) => r.day === day && r.metric === 'sleep_minutes')?.sourceId ?? rows.find((r) => r.day === day && r.metric === 'steps')?.sourceId;
  const days: Days = new Map();
  for (const r of rows) {
    if (r.sourceId !== source) continue;
    if (!days.has(r.day)) days.set(r.day, new Map());
    days.get(r.day)!.set(r.metric, r.value);
  }
  return { source, days };
}

export function nightOf(d: ReadonlyMap<string, number> | undefined): Night | null {
  const restingHr = d?.get('resting_hr_bpm');
  const sleepMinutes = d?.get('sleep_minutes');
  return restingHr === undefined || sleepMinutes === undefined ? null : { restingHr, sleepMinutes };
}

/** The day's recovery, null when it can't be worked out, and the nights before it that it is measured against. */
export function recoveryOf(days: Days, day: string): { recovered: number | null; before: Night[] } {
  const tonight = nightOf(days.get(day));
  const before = [...days].filter(([d]) => d < day).map(([, d]) => nightOf(d)).filter((n): n is Night => n !== null);
  return { recovered: tonight && recovery(tonight, before), before };
}

async function dayText({ store, workouts }: TrainingDeps, orgId: string, args: Record<string, unknown>): Promise<string> {
  const day = dayOf(args.day, 'day');
  const { maxHr, sex } = whoOf(args);
  const { source, days } = await sourceDays(store, orgId, addDays(day, -RECOVERY_WINDOW), day);
  const today = days.get(day);
  if (!today) return `No hay datos de salud del ${day}: la pulsera no se ha sincronizado o no se llevaba puesta.`;

  const lines = [`Salud del ${day}:`];
  const slept = today.get('sleep_minutes');
  if (slept === undefined) lines.push('- Sueño: faltan datos (la pulsera no ha dado ningún sueño que acabe ese día).');
  else {
    const m = (name: string) => hours(today.get(name) ?? 0);
    lines.push(
      `- Sueño: ${hours(slept)} dormido de ${m('in_bed_minutes')}. Profundo ${m('deep_sleep_minutes')}, ligero ${m('light_sleep_minutes')}, REM ${m('rem_sleep_minutes')}, despierto ${m('awake_minutes')}.`,
    );
    const said = source ? saidAwake(await workouts.dayRecords(source, ['awake'], [day])) : [];
    if (said.length) lines.push(`  Ya corregido con lo que contó: despierto ${said.map((a) => `${a.start.slice(11)}–${a.end.slice(11)} (id ${a.id})`).join(', ')}.`);
  }
  const resting = today.get('resting_hr_bpm');
  lines.push(resting === undefined ? '- Pulso en reposo: faltan datos (hacen falta un sueño y dos horas de pulso real desde medianoche).' : `- Pulso en reposo: ${resting} bpm.`);

  const tonight = nightOf(today);
  const { recovered, before } = recoveryOf(days, day);
  if (!tonight) lines.push('- Recuperación: faltan datos (hacen falta el sueño y el pulso en reposo de esa noche).');
  else if (recovered === null) lines.push(`- Recuperación: faltan datos (${before.length} de las ${RECOVERY_MIN_NIGHTS} noches anteriores que hacen falta para saber lo normal suyo).`);
  else lines.push(`- Recuperación: ${recovered} de 100 (estimación de Ghostaff con el pulso en reposo y el sueño, frente a sus ${before.length} noches anteriores; sin HRV).`);

  if (maxHr === null || !sex) lines.push('- Esfuerzo: sin calcular (pasa max_hr y sex).');
  else if (resting === undefined) lines.push('- Esfuerzo: faltan datos (hace falta el pulso en reposo).');
  else {
    const value = effort(await blocksOf(store, orgId, day), { restingHr: resting, maxHr, sex });
    lines.push(`- Esfuerzo: ${String(value).replace('.', ',')} de ${EFFORT_MAX} (estimación de Ghostaff con el pulso; se queda corta si la pulsera no lo midió al moverse).`);
  }
  const steps = today.get('steps');
  if (steps !== undefined) lines.push(`- Pasos: ${steps}, ${km(today.get('distance_m') ?? 0)}.`);
  return lines.join('\n');
}

export interface Kept {
  id: string;
  day: string;
  start: string;
  end: string;
  sport: string;
  minutes: number;
  distance: number;
  avgHr: number | null;
  note: string | null;
}

export function keptOf(r: HealthRecord): Kept {
  const p = r.payload;
  return {
    id: r.externalId, day: String(p.date), start: String(p.start), end: String(p.end), sport: String(p.sport), minutes: Number(p.minutes),
    distance: typeof p.distance_m === 'number' ? p.distance_m : 0, avgHr: typeof p.avg_hr_bpm === 'number' ? p.avg_hr_bpm : null, note: typeof p.note === 'string' ? p.note : null,
  };
}

export const KIND_WORDS: Record<Activity['kind'], string> = { running: 'carrera', walking: 'caminata', other: 'actividad con pulso alto' };

async function activitiesText({ store, workouts }: TrainingDeps, orgId: string, args: Record<string, unknown>): Promise<string> {
  const from = dayOf(args.from, 'from');
  const to = dayOf(args.to, 'to');
  if (from > to) throw new ToolError('`from` no puede ser después de `to`.');
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  if (days.length > MAX_ACTIVITY_DAYS) throw new ToolError(`Como mucho ${MAX_ACTIVITY_DAYS} días por consulta: pide un rango más corto.`);

  // A day of margin before: one kept yesterday may run past midnight.
  const read = (await workouts.kept(orgId, addDays(from, -1), to, MAX_KEPT)).map(keptOf);
  const kept = read.filter((k) => k.day >= from);
  const found: string[] = [];
  for (const day of days) {
    for (const a of detectActivities(await blocksOf(store, orgId, day))) {
      const start = `${day} ${a.start}`;
      const end = a.end === '24:00' ? `${addDays(day, 1)} 00:00` : `${day} ${a.end}`;
      if (read.some((k) => k.start < end && start < k.end)) continue;
      const pulse = a.avg_hr_bpm ? `, pulso medio ${a.avg_hr_bpm} (máx ${a.max_hr_bpm})` : ', sin pulso medido';
      found.push(`- ${day} ${a.start}–${a.end}: ${KIND_WORDS[a.kind]}, ${a.minutes} min, ${a.steps} pasos, ${km(a.distance_m)}${pulse}`);
    }
  }
  const lines: string[] = [];
  if (!kept.length) lines.push(`No hay entrenamientos guardados del ${from} al ${to}.`);
  else {
    lines.push(`Entrenamientos guardados del ${from} al ${to} (${kept.length}):`);
    for (const k of kept) {
      const extra = [k.distance ? km(k.distance) : '', k.avgHr ? `pulso medio ${k.avgHr}` : '', k.note ?? ''].filter(Boolean).join(', ');
      lines.push(`- ${k.start} → ${k.end.slice(11)}: ${k.sport}, ${k.minutes} min${extra ? `, ${extra}` : ''} (id ${k.id})`);
    }
    const totals = new Map<string, { n: number; minutes: number; distance: number }>();
    for (const k of kept) {
      const t = totals.get(k.sport) ?? { n: 0, minutes: 0, distance: 0 };
      totals.set(k.sport, { n: t.n + 1, minutes: t.minutes + k.minutes, distance: t.distance + k.distance });
    }
    lines.push('Totales:');
    for (const [sport, t] of [...totals].sort(([, a], [, b]) => b.minutes - a.minutes)) lines.push(`- ${sport}: ${t.n}, ${hours(t.minutes)}${t.distance ? `, ${km(t.distance)}` : ''}`);
    lines.push(`- Todo: ${kept.length}, ${hours(kept.reduce((s, k) => s + k.minutes, 0))}`);
  }
  lines.push(found.length ? 'Detectadas por la pulsera, sin guardar (pregunta qué fueron):' : 'La pulsera no muestra ninguna otra sesión en estas fechas.', ...found);
  return lines.join('\n');
}

/** A local wall time in Madrid, as an instant. */
const instant = (local: string) => new Date(Date.parse(madridDayStart(local.slice(0, 10))) + minuteOfDay(local.slice(11)) * 60_000).toISOString();

async function refresh(workouts: WorkoutStore, sourceId: string, day: string) {
  await workouts.replaceDayMetrics(sourceId, [day], manualDailyMetrics(await workouts.dayRecords(sourceId, ['workout'], [day])));
}

async function saveText({ store, workouts }: TrainingDeps, orgId: string, args: Record<string, unknown>, now: Date): Promise<string> {
  const day = dayOf(args.day, 'day');
  const from = timeOf(args.start, 'start');
  const to = timeOf(args.end, 'end');
  if (from === to) throw new ToolError('`end` no puede ser igual que `start`.');
  const sport = typeof args.sport === 'string' ? args.sport.trim().toLocaleLowerCase('es') : '';
  if (!sport || sport.length > 60) throw new ToolError('`sport` tiene que ser texto de 1 a 60 caracteres.');
  const said = args.distance_m;
  if (said !== undefined && !(typeof said === 'number' && said >= 0 && said <= 1_000_000)) throw new ToolError('`distance_m` tiene que ser un número de metros.');
  const note = args.note;
  if (note !== undefined && (typeof note !== 'string' || note.length > 500)) throw new ToolError('`note` tiene que ser texto de hasta 500 caracteres.');

  const nextDay = to < from;
  const start = `${day} ${from}`;
  const end = `${nextDay ? addDays(day, 1) : day} ${to}`;
  if (Date.parse(instant(start)) > now.getTime()) throw new ToolError('Ese entrenamiento aún no ha empezado: solo se guardan los ya hechos.');
  const minutes = minuteOfDay(to) - minuteOfDay(from) + (nextDay ? 24 * 60 : 0);

  // The band's numbers of the day it started: past midnight they are the part before it.
  const stats = sessionStats(await blocksOf(store, orgId, day), minuteOfDay(from), minuteOfDay(from) + minutes);
  const distance = said ?? (stats.distance_m || undefined);
  const payload: Record<string, unknown> = { date: day, start, end, minutes, sport };
  if (distance !== undefined) payload.distance_m = distance;
  if (stats.steps) payload.steps = stats.steps;
  if (stats.avg_hr_bpm) Object.assign(payload, { avg_hr_bpm: stats.avg_hr_bpm, max_hr_bpm: stats.max_hr_bpm });
  if (note) payload.note = note;
  const id = `w-${createHash('sha256').update(start).digest('hex').slice(0, 10)}`;
  const sourceId = await workouts.source(orgId, MANUAL_PROVIDER, MANUAL_ACCOUNT, CONSENT_VERSION);
  await workouts.upsertRecords(orgId, sourceId, MANUAL_PROVIDER, [{ kind: 'workout', externalId: id, startsAt: instant(start), endsAt: instant(end), payload }], now);
  await refresh(workouts, sourceId, day);
  const what = [`${minutes} min`, distance ? km(distance) : '', stats.avg_hr_bpm ? `pulso medio ${stats.avg_hr_bpm}` : 'sin pulso medido'].filter(Boolean).join(', ');
  return `Guardado: ${sport}, ${start} → ${to}, ${what} (id ${id}).`;
}

async function deleteText({ workouts }: TrainingDeps, orgId: string, args: Record<string, unknown>): Promise<string> {
  if (typeof args.id !== 'string' || !args.id) throw new ToolError('`id` tiene que ser el id de un entrenamiento guardado.');
  const gone = await workouts.remove(orgId, 'workout', args.id);
  if (!gone) throw new ToolError(`No hay ningún entrenamiento guardado con el id ${args.id}.`);
  await refresh(workouts, gone.sourceId, gone.day);
  return `Borrado el entrenamiento ${args.id} del ${gone.day}.`;
}

/** The day's metrics of its band worked out again, with what the person said of the night. */
async function refreshBand(workouts: WorkoutStore, sourceId: string, day: string): Promise<Map<string, number>> {
  const metrics = veepooDailyMetrics(await workouts.dayRecords(sourceId, METRIC_KINDS, [day]));
  await workouts.replaceDayMetrics(sourceId, [day], metrics);
  return new Map(metrics.map((m) => [m.metric, m.value]));
}

const nightText = (m: ReadonlyMap<string, number>) => `${hours(m.get('sleep_minutes') ?? 0)} dormido y ${hours(m.get('awake_minutes') ?? 0)} despierto`;

async function awakeSaveText({ store, workouts }: TrainingDeps, orgId: string, args: Record<string, unknown>, now: Date): Promise<string> {
  const day = dayOf(args.day, 'day');
  const from = timeOf(args.start, 'start');
  const to = timeOf(args.end, 'end');
  if (from === to) throw new ToolError('`end` no puede ser igual que `start`.');
  const { source } = await sourceDays(store, orgId, day, day);
  const records = source ? await workouts.dayRecords(source, ['sleep'], [day]) : [];
  const night = veepooNight(records);
  if (!source || night.length === 0) throw new ToolError(`No hay ninguna noche de la pulsera que acabe el ${day}: no hay nada que corregir.`);
  if (!veepooNightStages(records)) throw new ToolError('La pulsera no dio las fases de esa noche minuto a minuto, así que no se puede corregir. Apúntalo en tu memoria.');

  // An hour is of the night's own day or of the evening before, whichever falls in the night.
  const [since, until] = [night[0]!.start, night.at(-1)!.end];
  const spans = [addDays(day, -1), day].map((d) => ({ start: `${d} ${from}`, end: `${to < from ? addDays(d, 1) : d} ${to}` }));
  const span = spans.find((s) => s.start < until && since < s.end);
  if (!span) throw new ToolError(`Ese rato cae fuera de la noche, que para la pulsera fue de ${since.slice(11)} a ${until.slice(11)}: no hay nada que corregir.`);
  if (span.start <= since && span.end >= until) throw new ToolError('Ese rato cubre la noche entera. Pregunta otra vez las horas.');

  const id = `awake:${span.start.replace(' ', 'T')}`;
  const payload = { date: day, time: span.end.slice(11), ...span };
  await workouts.upsertRecords(orgId, source, 'veepoo', [{ kind: 'awake', externalId: id, startsAt: instant(span.start), endsAt: instant(span.end), payload }], now);
  return `Corregido: despierto ${from}–${to} (id ${id}). La noche queda en ${nightText(await refreshBand(workouts, source, day))}. Guarda otra vez el panel del ${day}.`;
}

async function awakeDeleteText({ workouts }: TrainingDeps, orgId: string, args: Record<string, unknown>): Promise<string> {
  if (typeof args.id !== 'string' || !args.id) throw new ToolError('`id` tiene que ser el id de un rato despierto.');
  const gone = await workouts.remove(orgId, 'awake', args.id);
  if (!gone) throw new ToolError(`No hay ningún rato despierto con el id ${args.id}.`);
  return `Quitado. La noche del ${gone.day} queda en ${nightText(await refreshBand(workouts, gone.sourceId, gone.day))}. Guarda otra vez el panel de ese día.`;
}

/** What one of TRAINING_SPECS answers. The caller has checked that this space's agents may read its health. */
export function runTraining(deps: TrainingDeps, orgId: string, name: string, args: Record<string, unknown>, now = new Date()): Promise<string> {
  if (name === 'health_day') return dayText(deps, orgId, args);
  if (name === 'health_activities') return activitiesText(deps, orgId, args);
  if (name === 'health_workout_save') return saveText(deps, orgId, args, now);
  if (name === 'health_workout_delete') return deleteText(deps, orgId, args);
  if (name === 'health_awake_save') return awakeSaveText(deps, orgId, args, now);
  if (name === 'health_awake_delete') return awakeDeleteText(deps, orgId, args);
  throw new Error(`${name} is not a training tool`);
}

// ---- The store over Supabase ----

interface KeptRow {
  external_id: string;
  starts_at: string | null;
  ends_at: string | null;
  payload: Record<string, unknown>;
}

/** Kept workouts over Supabase, on the bands' store: every query filtered by the organisation and the `manual` provider. */
export function supabaseWorkoutStore(admin: SupabaseClient, bands: HealthIngestStore): WorkoutStore {
  const records = () => admin.schema('health').from('records');
  return {
    ...bands,
    async kept(orgId, from, to, max) {
      const { data, error } = await records()
        .select('external_id, starts_at, ends_at, payload')
        .eq('org_id', orgId)
        .eq('provider', MANUAL_PROVIDER)
        .eq('kind', 'workout')
        .gte('payload->>date', from)
        .lte('payload->>date', to)
        .order('starts_at')
        .limit(max)
        .returns<KeptRow[]>();
      if (error) throw error;
      return (data ?? []).map((r) => ({ kind: 'workout', externalId: r.external_id, startsAt: r.starts_at, endsAt: r.ends_at, payload: r.payload }));
    },
    async remove(orgId, kind, externalId) {
      const { data, error } = await records()
        .delete()
        .eq('org_id', orgId)
        .eq('provider', kind === 'workout' ? MANUAL_PROVIDER : 'veepoo')
        .eq('kind', kind)
        .eq('external_id', externalId)
        .select('source_id, payload')
        .returns<{ source_id: string; payload: Record<string, unknown> }[]>();
      if (error) throw error;
      const row = data?.[0];
      return row ? { sourceId: row.source_id, day: String(row.payload.date) } : null;
    },
  };
}
