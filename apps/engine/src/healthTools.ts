// The agents' health tools (docs/plans/ongoing/wearables.md, Readers): a person's kept health history, read from
// `health.*` with the engine's service role. No approval: they read, or keep a workout its person tells them, in that person's own history.
//
// - health_sources: which bands, since when, which days.
// - health_metrics: the daily metrics (METRICS' names) of a range of days.
// - health_events: sleeps and workouts, from the makers that have them (events.ts).
// - health_samples: one day's blocks of a band that sends them (Veepoo's 5-minute samples), for «¿cómo ha ido mi
//   pulso esta tarde?».
// - and, where workouts can be kept, the day's summary and the training ones (healthTraining.ts).
//
// Who gets them is decided by the database (health.agents_may_read): only a personal space whose one member is the
// person it belongs to, asked when they are offered and again on every call. They are not a connected account, so
// restrictTo never takes them from an agent: every agent of that space works for that one person.
//
// The pulse a band makes up lying still (`phantomPulse`) is shown as no pulse.
//
// Every read names the organisation; nothing here can reach another one's rows.

import type { SupabaseClient } from '@supabase/supabase-js';
import { EVENT_KINDS, type EventKind, eventKindsOf, type HealthEvent, healthEvent, type HealthRecord, makersWith, MANUAL_PROVIDER, METRICS, type MetricName, realPulse } from '@ghostaff/shared/health';
import { runTraining, TRAINING_SPECS, type WorkoutStore } from './healthTraining';
import { fitted, validDay } from './finance';
import { log, nameOnly } from './log';
import { type AgentTools, NO_TOOLS, step, ToolError, type ToolSpec, WORKING } from './tools';

/** The longest range of days one health_metrics call reads. */
export const MAX_METRIC_DAYS = 366;
/** The longest range of days one health_events call reads. */
export const MAX_EVENT_DAYS = 92;
/** The most metric values one call reads: a year of every metric of two bands is well under it. */
export const MAX_ROWS = 10_000;
/** The most events one call reads. */
export const MAX_EVENTS = 2000;
/** The most blocks one day reads: a band's 1-minute blocks, two bands. */
export const MAX_SAMPLES = 3000;

const DAY_MS = 86_400_000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface HealthSource {
  id: string;
  provider: string;
  /** Kept through a connection in Conexiones (not an import nor a bridge app). */
  connected: boolean;
  consentedAt: string;
  /** The band's model and firmware, from its `device` record. */
  device: { model: string; firmware: string } | null;
  /** The first and last day it has daily metrics for. */
  firstDay: string | null;
  lastDay: string | null;
}

export interface MetricRow {
  sourceId: string;
  day: string;
  metric: string;
  value: number;
  unit: string;
}

export interface EventRow {
  provider: string;
  record: HealthRecord;
}

export interface SampleRow {
  sourceId: string;
  /** The band's local minute, HH:MM. */
  time: string;
  hr: number | null;
  steps: number | null;
  /** Metres. */
  distance: number | null;
}

/** Reads of one organisation's kept health, as the engine. Each list is in order and at most `max + 1` long. */
export interface HealthReadStore {
  /** Whether that space's agents may read its health (health.agents_may_read). */
  mayRead(orgId: string): Promise<boolean>;
  sources(orgId: string): Promise<HealthSource[]>;
  /** By day, then metric; `metrics` null for all of them. */
  metrics(orgId: string, from: string, to: string, metrics: readonly string[] | null, max: number): Promise<MetricRow[]>;
  /** The records of one kind that start in [startsFrom, startsBefore), by start. */
  events(orgId: string, kind: EventKind, startsFrom: string, startsBefore: string, max: number): Promise<EventRow[]>;
  /** The `sample` records of the band's local day, by time. */
  samples(orgId: string, day: string, max: number): Promise<SampleRow[]>;
}

export interface HealthReadDeps {
  store: HealthReadStore;
  /** Where the workouts a person confirms are kept; without it, only the tools that read. */
  workouts?: WorkoutStore;
}

const METRIC_NAMES = Object.keys(METRICS) as MetricName[];
const isMetric = (s: string): s is MetricName => (METRIC_NAMES as string[]).includes(s);
const EVENT_WORDS: Record<EventKind, string> = { sleep: 'sueños', workout: 'entrenamientos' };

const SPECS: ToolSpec[] = [
  {
    name: 'health_sources',
    description:
      'Lee de qué pulseras o relojes guarda datos de salud este espacio: la marca, el modelo, desde cuándo se guardan y de qué días hay datos. ' +
      'Úsala antes que las demás si no sabes qué hay. Solo lee.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'health_metrics',
    description:
      `Lee las métricas diarias de salud guardadas, de un día a otro (como mucho ${MAX_METRIC_DAYS} días): una línea por día y fuente, con las unidades al principio. ` +
      'El día es el día local de la pulsera. Un día con pasos 0 y sin pulso suele ser un día sin llevar la pulsera. ' +
      `Métricas: ${METRIC_NAMES.map((m) => `${m} (${METRICS[m].unit})`).join(', ')}. Solo lee.`,
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Primer día, AAAA-MM-DD.' },
        to: { type: 'string', description: 'Último día, AAAA-MM-DD (incluido).' },
        metrics: { type: 'array', items: { type: 'string' }, description: 'Solo estas métricas; sin ella, todas. Pide pocas para rangos largos.' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'health_events',
    description:
      `Lee los sueños (sleep) o entrenamientos (workout) guardados, de un día a otro (como mucho ${MAX_EVENT_DAYS} días), con su hora local de inicio y fin y sus valores ` +
      '(minutos de cada fase del sueño, esfuerzo, pulso, energía, minutos en cada zona de pulso). Un sueño cuenta el día en que acaba; un entrenamiento, el día en que empieza. ' +
      'No todas las pulseras los registran: si no hay, la respuesta lo dice. Solo lee.',
    input_schema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...EVENT_KINDS], description: 'sleep o workout.' },
        from: { type: 'string', description: 'Primer día, AAAA-MM-DD.' },
        to: { type: 'string', description: 'Último día, AAAA-MM-DD (incluido).' },
      },
      required: ['kind', 'from', 'to'],
    },
  },
  {
    name: 'health_samples',
    description:
      'Lee los bloques de un día de la pulsera (cada 5 minutos en la Veepoo): la hora, el pulso y los pasos de cada bloque, y al final el pulso medio y máximo y los pasos del tramo. ' +
      'Para preguntas de un rato concreto («¿cómo ha ido mi pulso esta tarde?»); para días enteros o tendencias, health_metrics. ' +
      'El pulso no se mide en todos los bloques; un tramo largo sin pulso ni pasos suele ser la pulsera sin llevar. ' +
      'Puedes acotar el tramo con from_time y to_time. Solo lee.',
    input_schema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: 'El día, AAAA-MM-DD (día local de la pulsera).' },
        from_time: { type: 'string', description: 'Desde esta hora, HH:MM (incluida).' },
        to_time: { type: 'string', description: 'Hasta esta hora, HH:MM (incluida).' },
      },
      required: ['day'],
    },
  },
];

const STEP = 'Mirando tus datos de salud';
const NO_LONGER = 'Ya no puedo leer tus datos de salud: solo se leen en un espacio personal en el que no hay nadie más.';
const DOWN = 'No he podido leer tus datos de salud ahora. Prueba otra vez en un momento.';

/** What a source is called in a line: its maker, and its model when two sources share a maker. */
function labels(sources: HealthSource[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const s of sources) count.set(s.provider, (count.get(s.provider) ?? 0) + 1);
  return new Map(sources.map((s) => [s.id, (count.get(s.provider) ?? 0) > 1 ? `${s.provider} ${s.device?.model ?? s.id.slice(0, 8)}` : s.provider]));
}

const named = (s: HealthSource) => (s.device ? `${s.provider} ${s.device.model}` : s.provider);

/**
 * The health tools of `orgId`, or none: none where its agents may not read health, and none where it keeps no
 * history. Built per reply or run; every call asks the database again.
 */
export async function healthToolsOf(deps: HealthReadDeps, orgId: string): Promise<AgentTools> {
  const { store, workouts } = deps;
  if (!(await store.mayRead(orgId))) return NO_TOOLS;
  const sources = await store.sources(orgId);
  if (!sources.length) return NO_TOOLS;
  const specs = workouts ? [...SPECS, ...TRAINING_SPECS] : SPECS;
  const training = new Set(TRAINING_SPECS.map((s) => s.name));
  const known = new Set(specs.map((s) => s.name));
  const bands = sources.filter((s) => s.provider !== MANUAL_PROVIDER);
  const whose = bands.length ? `${bands.length > 1 ? 'tus pulseras' : 'tu pulsera'} (${bands.map(named).join(', ')})` : 'tus entrenamientos';
  return {
    specs,
    accounts: [`Salud: el histórico guardado de ${whose}, ${workouts ? 'leer, guardar los entrenamientos que te confirme y corregir sus noches con lo que te cuente' : 'solo leer'} (herramientas health_*)`],
    accountProviders: [''],
    stepFor: (name) => (known.has(name) ? step(STEP) : WORKING),
    writes: (name) => !known.has(name),
    actionFor: (name) => name,
    editableFor: () => [],
    async run(name, input) {
      if (!known.has(name)) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      const args = input as Record<string, unknown>;
      try {
        if (!(await store.mayRead(orgId))) return { content: NO_LONGER, isError: true };
        if (workouts && training.has(name)) return { content: await runTraining({ store, workouts }, orgId, name, args), isError: false };
        if (name === 'health_sources') return { content: sourcesText(await store.sources(orgId)), isError: false };
        if (name === 'health_metrics') return { content: await metricsText(store, orgId, sources, args), isError: false };
        if (name === 'health_events') return { content: await eventsText(store, orgId, sources, args), isError: false };
        return { content: await samplesText(store, orgId, sources, args), isError: false };
      } catch (e) {
        if (e instanceof ToolError) return { content: e.message, isError: true };
        log.error('engine.health.tool.failed', { tool: name, error: nameOnly(e) });
        return { content: DOWN, isError: true };
      }
    },
  };
}

/** The health tools (ChatDeps `healthToolsFor`), or none when they cannot be read: a reply or a run never fails on them. */
export async function healthTools(deps: { healthToolsFor?(orgId: string): Promise<AgentTools> }, orgId: string): Promise<AgentTools> {
  if (!deps.healthToolsFor) return NO_TOOLS;
  return deps.healthToolsFor(orgId).catch((e: unknown) => {
    log.error('engine.health.tools.failed', { error: nameOnly(e) });
    return NO_TOOLS;
  });
}

// ---- Input ----

function dayArg(raw: unknown, field: string): string {
  const day = typeof raw === 'string' ? raw.trim() : '';
  if (!validDay(day)) throw new ToolError(`\`${field}\` tiene que ser una fecha AAAA-MM-DD.`);
  return day;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;

function rangeArgs(args: Record<string, unknown>, maxDays: number): { from: string; to: string } {
  const from = dayArg(args.from, 'from');
  const to = dayArg(args.to, 'to');
  if (from > to) throw new ToolError('`from` no puede ser después de `to`.');
  if (daysBetween(from, to) > maxDays) throw new ToolError(`Como mucho ${maxDays} días por consulta: pide un rango más corto.`);
  return { from, to };
}

function metricsArg(raw: unknown): MetricName[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || !raw.every((m) => typeof m === 'string')) throw new ToolError('`metrics` tiene que ser una lista de nombres de métrica.');
  if (!raw.length) return null;
  const unknown = (raw as string[]).find((m) => !isMetric(m));
  if (unknown !== undefined) {
    throw new ToolError(`No conozco la métrica ${unknown}. Las que hay: ${METRIC_NAMES.map((m) => `${m} (${METRICS[m].unit})`).join(', ')}.`);
  }
  return [...new Set(raw as MetricName[])];
}

function timeArg(raw: unknown, field: string): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !TIME.test(raw.trim())) throw new ToolError(`\`${field}\` tiene que ser una hora HH:MM.`);
  return raw.trim();
}

// ---- Saying it ----

function sourcesText(sources: HealthSource[]): string {
  if (!sources.length) return 'Este espacio ya no guarda datos de salud de ninguna pulsera.';
  const how = (s: HealthSource) => (s.provider === 'veepoo' ? 'enviado por su app puente' : s.provider === MANUAL_PROVIDER ? 'lo que la persona ha confirmado a sus agentes' : s.connected ? 'sincronizado desde Conexiones' : 'importado de una exportación');
  const lines = sources.map((s) => {
    const what = s.device ? `${s.provider}: pulsera ${s.device.model} (firmware ${s.device.firmware})` : s.provider;
    const days = s.firstDay && s.lastDay ? `datos del ${s.firstDay} al ${s.lastDay}` : 'sin datos diarios todavía';
    return `- ${what} · histórico guardado en Ghostaff desde ${s.consentedAt.slice(0, 10)}, ${how(s)} · ${days}`;
  });
  return [`Fuentes de salud de este espacio (${sources.length}):`, ...lines].join('\n');
}

async function metricsText(store: HealthReadStore, orgId: string, sources: HealthSource[], args: Record<string, unknown>): Promise<string> {
  const { from, to } = rangeArgs(args, MAX_METRIC_DAYS);
  const asked = metricsArg(args.metrics);
  const read = await store.metrics(orgId, from, to, asked, MAX_ROWS);
  const more = read.length > MAX_ROWS;
  const rows = read.slice(0, MAX_ROWS);
  if (!rows.length) return `No hay métricas de salud guardadas del ${from} al ${to}.`;
  const label = labels(sources);
  const units = new Map<string, string>();
  const lines = new Map<string, Map<string, string>>();
  for (const r of rows) {
    units.set(r.metric, r.unit);
    const key = `${r.day} ${label.get(r.sourceId) ?? 'otra fuente'}`;
    if (!lines.has(key)) lines.set(key, new Map());
    lines.get(key)!.set(r.metric, String(r.value));
  }
  const head = [`Métricas diarias de salud del ${from} al ${to} (día local de la pulsera):`];
  if (more) head.push(`Hay más de ${MAX_ROWS} valores en estas fechas: solo leo hasta el ${rows.at(-1)!.day}. Pide menos métricas o un rango más corto.`);
  head.push(`Unidades: ${[...units].sort(([a], [b]) => a.localeCompare(b)).map(([m, u]) => `${m} ${u}`).join(' · ')}`);
  const body = [...lines].map(
    ([key, values]) =>
      `${key}: ${[...values]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([m, v]) => `${m} ${v}`)
        .join(' · ')}`,
  );
  const tail: string[] = [];
  if (!more) {
    const seen = new Set(rows.map((r) => r.day));
    const missing: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) if (!seen.has(d)) missing.push(d);
    if (missing.length) tail.push(missing.length <= 20 ? `Sin datos: ${missing.join(', ')}.` : `Sin datos en ${missing.length} días de estas fechas.`);
    for (const m of asked ?? []) if (!units.has(m)) tail.push(`Sin ningún dato de ${m} en estas fechas.`);
  }
  return fitted(head, body, tail, (n) => `…y ${n} días más que no caben: pide menos métricas o un rango más corto.`);
}

function eventLine(e: HealthEvent): string {
  const parts = [`${e.start} → ${e.end ?? 'sin fin'}`];
  if (e.sport) parts.push(e.sport);
  if (e.nap) parts.push('siesta');
  if (!e.scored) parts.push('sin puntuar');
  for (const [m, v] of Object.entries(e.values) as [MetricName, number][]) parts.push(`${m} ${v} ${METRICS[m].unit}`);
  if (e.zoneMinutes) parts.push(`minutos en zonas de pulso 0–5: ${e.zoneMinutes.join('/')}`);
  return `- ${e.day} ${e.source}: ${parts.join(' · ')}`;
}

async function eventsText(store: HealthReadStore, orgId: string, sources: HealthSource[], args: Record<string, unknown>): Promise<string> {
  const kind = args.kind;
  if (typeof kind !== 'string' || !(EVENT_KINDS as readonly string[]).includes(kind)) throw new ToolError('`kind` tiene que ser sleep o workout.');
  const k = kind as EventKind;
  const { from, to } = rangeArgs(args, MAX_EVENT_DAYS);
  // A day of margin each side: a sleep ending on `from` began the day before, and a local day is not a UTC one.
  const read = await store.events(orgId, k, `${addDays(from, -1)}T00:00:00.000Z`, `${addDays(to, 2)}T00:00:00.000Z`, MAX_EVENTS);
  const more = read.length > MAX_EVENTS;
  const events = read
    .slice(0, MAX_EVENTS)
    .map((r) => healthEvent(r.provider, r.record))
    .filter((e): e is HealthEvent => e !== null && e.day >= from && e.day <= to)
    .sort((a, b) => a.start.localeCompare(b.start));
  const word = EVENT_WORDS[k];
  if (!events.length) {
    const givers = sources.filter((s) => eventKindsOf(s.provider).includes(k));
    const why = givers.length
      ? ''
      : ` Ninguna fuente de este espacio (${[...new Set(sources.map((s) => s.provider))].join(', ')}) registra ${word}; solo los trae un histórico de: ${makersWith(k).join(', ')}.`;
    return `No hay ${word} guardados del ${from} al ${to}.${why}`;
  }
  const head = [`${word[0]!.toUpperCase()}${word.slice(1)} del ${from} al ${to} (${events.length}), en hora local:`];
  if (more) head.push(`Hay más de ${MAX_EVENTS} en estas fechas: pide un rango más corto.`);
  return fitted(head, events.map(eventLine), [], (n) => `…y ${n} más que no caben: pide un rango más corto.`);
}

const NOTHING = (s: SampleRow) => !s.hr && !s.steps;
/**
 * Blocks in a row without pulse nor steps folded into one line: from three, a quarter of an hour of 5-minute blocks.
 * Fewer stay as they are: the band measures the pulse only every other block, so one alone is usual.
 */
const FOLD_EMPTY = 3;

async function samplesText(store: HealthReadStore, orgId: string, sources: HealthSource[], args: Record<string, unknown>): Promise<string> {
  const day = dayArg(args.day, 'day');
  const fromTime = timeArg(args.from_time, 'from_time');
  const toTime = timeArg(args.to_time, 'to_time');
  if (fromTime && toTime && fromTime > toTime) throw new ToolError('`from_time` no puede ser después de `to_time`.');
  const read = await store.samples(orgId, day, MAX_SAMPLES);
  // Told over the whole day, so a short stretch asked for reads the same as the day.
  const kept = read.slice(0, MAX_SAMPLES);
  const real = [...new Set(kept.map((s) => s.sourceId))].flatMap((id) => realPulse(kept.filter((s) => s.sourceId === id)));
  const rows = real.filter((s) => (!fromTime || s.time >= fromTime) && (!toTime || s.time <= toTime));
  const span = fromTime || toTime ? ` de ${fromTime ?? '00:00'} a ${toTime ?? '23:59'}` : '';
  if (!rows.length) return `No hay bloques de la pulsera guardados el ${day}${span}.`;
  const byId = new Map(sources.map((s) => [s.id, s]));
  const groups = new Map<string, SampleRow[]>();
  for (const r of rows) groups.set(r.sourceId, [...(groups.get(r.sourceId) ?? []), r]);
  const head: string[] = [];
  if (read.length > MAX_SAMPLES) head.push(`Hay más de ${MAX_SAMPLES} bloques ese día: solo leo los primeros.`);
  const body: string[] = [];
  for (const [sourceId, blocks] of groups) {
    const source = byId.get(sourceId);
    body.push(`Bloques de la pulsera ${source ? named(source) : 'de otra fuente'} el ${day}${span}, hora local de la pulsera (hora pulso_bpm pasos; — es sin medir):`);
    for (let i = 0; i < blocks.length; ) {
      const b = blocks[i]!;
      if (NOTHING(b)) {
        let j = i;
        while (j + 1 < blocks.length && NOTHING(blocks[j + 1]!)) j++;
        if (j - i + 1 >= FOLD_EMPTY) {
          body.push(`${b.time}–${blocks[j]!.time} sin pulso ni pasos`);
          i = j + 1;
          continue;
        }
      }
      body.push(`${b.time} ${b.hr ? b.hr : '—'} ${b.steps ?? '—'}`);
      i++;
    }
    const hrs = blocks.map((b) => b.hr).filter((h): h is number => !!h);
    const steps = blocks.reduce((sum, b) => sum + (b.steps ?? 0), 0);
    const pulse = hrs.length ? `pulso medio ${Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length)} bpm (máx ${Math.max(...hrs)})` : 'sin pulso medido';
    body.push(`En este tramo: ${pulse}, ${steps} pasos.`);
  }
  return fitted(head, body, [], (n) => `…y ${n} líneas más que no caben: acota el tramo con from_time y to_time.`);
}

// ---- The store over Supabase ----

const PAGE = 1000;

/** Up to `max + 1` rows of a query read a page at a time (PostgREST answers at most 1,000 at once). */
async function paged<T>(max: number, page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; out.length <= max; from += PAGE) {
    const { data, error } = await page(from, Math.min(from + PAGE, max + 1) - 1);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < Math.min(PAGE, max + 1 - from)) break;
  }
  return out.slice(0, max + 1);
}

const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The store over Supabase, as the engine (service role): every query filtered by the organisation. */
export function supabaseHealthReadStore(admin: SupabaseClient): HealthReadStore {
  const health = () => admin.schema('health');
  return {
    async mayRead(orgId) {
      const { data, error } = await health().rpc('agents_may_read', { target_org: orgId });
      if (error) throw error;
      return data === true;
    },
    async sources(orgId) {
      const { data, error } = await health()
        .from('sources')
        .select('id, provider, connection_id, consented_at')
        .eq('org_id', orgId)
        .order('consented_at')
        .returns<{ id: string; provider: string; connection_id: string | null; consented_at: string }[]>();
      if (error) throw error;
      const rows = data ?? [];
      if (!rows.length) return [];
      const devices = await health()
        .from('records')
        .select('source_id, payload')
        .eq('org_id', orgId)
        .eq('kind', 'device')
        .returns<{ source_id: string; payload: Record<string, unknown> }[]>();
      if (devices.error) throw devices.error;
      const device = new Map((devices.data ?? []).map((d) => [d.source_id, d.payload]));
      const edge = async (sourceId: string, ascending: boolean) => {
        const r = await health().from('metrics').select('day').eq('org_id', orgId).eq('source_id', sourceId).order('day', { ascending }).limit(1).returns<{ day: string }[]>();
        if (r.error) throw r.error;
        return r.data?.[0]?.day ?? null;
      };
      return Promise.all(
        rows.map(async (s) => {
          const d = device.get(s.id);
          return {
            id: s.id,
            provider: s.provider,
            connected: s.connection_id !== null,
            consentedAt: s.consented_at,
            device: d && typeof d.model === 'string' && typeof d.firmware === 'string' ? { model: d.model, firmware: d.firmware } : null,
            firstDay: await edge(s.id, true),
            lastDay: await edge(s.id, false),
          };
        }),
      );
    },
    async metrics(orgId, from, to, metrics, max) {
      const rows = await paged(max, (a, b) => {
        let q = health().from('metrics').select('source_id, day, metric, value, unit').eq('org_id', orgId).gte('day', from).lte('day', to);
        if (metrics) q = q.in('metric', [...metrics]);
        return q.order('day').order('metric').order('source_id').range(a, b).returns<{ source_id: string; day: string; metric: string; value: number | string; unit: string }[]>();
      });
      return rows.map((r) => ({ sourceId: r.source_id, day: r.day, metric: r.metric, value: Number(r.value), unit: r.unit }));
    },
    async events(orgId, kind, startsFrom, startsBefore, max) {
      const rows = await paged(max, (a, b) =>
        health()
          .from('records')
          .select('provider, kind, external_id, starts_at, ends_at, payload')
          .eq('org_id', orgId)
          .eq('kind', kind)
          .gte('starts_at', startsFrom)
          .lt('starts_at', startsBefore)
          .order('starts_at')
          .order('id')
          .range(a, b)
          .returns<{ provider: string; kind: HealthRecord['kind']; external_id: string; starts_at: string | null; ends_at: string | null; payload: Record<string, unknown> }[]>(),
      );
      return rows.map((r) => ({ provider: r.provider, record: { kind: r.kind, externalId: r.external_id, startsAt: r.starts_at, endsAt: r.ends_at, payload: r.payload } }));
    },
    async samples(orgId, day, max) {
      // Only the fields a block is said with: a sample's payload keeps the band's raw fields too, a few KB each.
      const rows = await paged(max, (a, b) =>
        health()
          .from('records')
          .select('source_id, time:payload->>time, hr:payload->heart_rate_bpm, steps:payload->steps, distance:payload->distance_m')
          .eq('org_id', orgId)
          .eq('kind', 'sample')
          .eq('payload->>date', day)
          .order('payload->>time')
          .order('id')
          .range(a, b)
          .returns<{ source_id: string; time: string; hr: unknown; steps: unknown; distance: unknown }[]>(),
      );
      return rows.map((r) => ({ sourceId: r.source_id, time: r.time, hr: numOrNull(r.hr), steps: numOrNull(r.steps), distance: numOrNull(r.distance) }));
    },
  };
}
