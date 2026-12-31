// A Veepoo night: its stretches put together, its stages minute by minute, and what its person says they were awake
// for (docs/plans/ongoing/wearables.md, Training). The band calls lying awake REM or light sleep: the person's word
// wins over it, and the band's own record is kept as it came.

import type { HealthRecord } from './metrics';

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const SLEEP_FIELDS = ['deep_minutes', 'light_minutes', 'rem_minutes', 'awake_minutes'] as const;
const LOCAL = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/;
/** How far from the night's longest stretch another one still belongs to it. */
const SAME_NIGHT_MS = 2 * 3_600_000;

/** The stages in the order they are drawn, the deepest at the bottom. */
export const STAGES = ['Despierto', 'REM', 'Ligero', 'Profundo'] as const;
export type Stage = (typeof STAGES)[number];

export interface NightStages {
  /** Local, HH:MM. */
  start: string;
  spans: { stage: Stage; minutes: number }[];
}

/** Veepoo's stage by the three highest bits of a minute of the curve; 3 is lying awake. */
const VEEPOO_STAGES: Stage[] = ['Profundo', 'Ligero', 'REM', 'Despierto', 'Despierto'];
/** How far the curve may be from the night's own times or minutes and still be drawn. */
const CURVE_TOLERANCE = 5;

/**
 * A Veepoo `sleep` record's curve (`raw.sleepLine`, four hexadecimal digits a minute) as its stages one after another.
 * Null when it can't be read or doesn't add up to the record's own minutes: a night is drawn right or not at all.
 */
export function veepooStages(payload: Record<string, unknown>): NightStages | null {
  const raw = payload.raw as { sleepLine?: unknown } | null | undefined;
  const line = raw?.sleepLine;
  if (typeof line !== 'string' || !line || !/^([0-9a-f]{4})+$/i.test(line)) return null;
  const spans: NightStages['spans'] = [];
  const total: Record<Stage, number> = { Despierto: 0, REM: 0, Ligero: 0, Profundo: 0 };
  for (let i = 0; i < line.length; i += 4) {
    const stage = VEEPOO_STAGES[parseInt(line.slice(i, i + 4), 16) >> 13];
    if (!stage) return null;
    total[stage] += 1;
    const last = spans.at(-1);
    if (last?.stage === stage) last.minutes += 1;
    else spans.push({ stage, minutes: 1 });
  }
  const { start, end } = payload;
  if (typeof start !== 'string' || typeof end !== 'string') return null;
  const lasted = (Date.parse(`${end.replace(' ', 'T')}:00Z`) - Date.parse(`${start.replace(' ', 'T')}:00Z`)) / 60_000;
  const off = (a: number, b: unknown) => typeof b !== 'number' || Math.abs(a - b) > CURVE_TOLERANCE;
  if (off(line.length / 4, lasted) || off(total.Profundo, payload.deep_minutes) || off(total.Ligero, payload.light_minutes) || off(total.REM, payload.rem_minutes) || off(total.Despierto, payload.awake_minutes)) return null;
  return { start: start.slice(11), spans };
}

export interface VeepooSleep {
  start: string;
  end: string;
  deep: number;
  light: number;
  rem: number;
  awake: number;
}

/** A `sleep` record's stretch, or null when it can't be read. */
export function veepooSleep(r: HealthRecord): VeepooSleep | null {
  const { start, end } = r.payload;
  if (r.kind !== 'sleep' || typeof start !== 'string' || typeof end !== 'string' || !LOCAL.test(start) || !LOCAL.test(end) || end <= start) return null;
  const [deep, light, rem, awake] = SLEEP_FIELDS.map((f) => num(r.payload[f]));
  if (deep === undefined || light === undefined || rem === undefined || awake === undefined) return null;
  return { start, end, deep, light, rem, awake };
}

const at = (local: string) => Date.parse(`${local.replace(' ', 'T')}:00Z`);

/**
 * The night in a day's `sleep` records, in order: its longest stretch and those within two hours of it, each with the
 * minutes awake since the one before (`awakeBefore`), which no record counts.
 */
export function veepooNight(records: HealthRecord[]): (VeepooSleep & { record: HealthRecord; awakeBefore: number })[] {
  const all = records.flatMap((record) => {
    const s = veepooSleep(record);
    return s ? [{ ...s, record }] : [];
  });
  if (all.length === 0) return [];
  const longest = all.reduce((a, b) => (at(b.end) - at(b.start) > at(a.end) - at(a.start) ? b : a));
  // One that overlaps the longest is the same sleep read before it ended.
  const night = all
    .filter(
      (s) => s === longest || (s.start >= longest.end && at(s.start) - at(longest.end) <= SAME_NIGHT_MS) || (s.end <= longest.start && at(longest.start) - at(s.end) <= SAME_NIGHT_MS),
    )
    .sort((a, b) => a.start.localeCompare(b.start));
  return night.map((s, i) => ({ ...s, awakeBefore: i === 0 ? 0 : Math.max(0, (at(s.start) - at(night[i - 1]!.end)) / 60_000) }));
}

/** The times a person said they were awake in a night (`awake` records, `health_awake_save`), in order. */
export function saidAwake(records: HealthRecord[]): { id: string; start: string; end: string }[] {
  return records
    .flatMap(({ kind, externalId, payload: { start, end } }) =>
      kind === 'awake' && typeof start === 'string' && typeof end === 'string' && LOCAL.test(start) && LOCAL.test(end) && start < end ? [{ id: externalId, start, end }] : [],
    )
    .sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * A day's records as one night's stages: awake between stretches and whenever the person said so. `said` is the
 * minutes that only their word makes awake. Null when any stretch can't be drawn.
 */
export function veepooNightStages(records: HealthRecord[]): (NightStages & { said: number }) | null {
  const night = veepooNight(records);
  if (night.length === 0) return null;
  const minutes: Stage[] = [];
  for (const { record, awakeBefore } of night) {
    const stages = veepooStages(record.payload);
    if (!stages) return null;
    minutes.push(...Array<Stage>(awakeBefore).fill('Despierto'), ...stages.spans.flatMap((s) => Array<Stage>(s.minutes).fill(s.stage)));
  }
  const start = at(night[0]!.start);
  let said = 0;
  for (const a of saidAwake(records)) {
    const until = Math.min(minutes.length, (at(a.end) - start) / 60_000);
    for (let i = Math.max(0, (at(a.start) - start) / 60_000); i < until; i++) {
      if (minutes[i] !== 'Despierto') said += 1;
      minutes[i] = 'Despierto';
    }
  }
  const spans: NightStages['spans'] = [];
  for (const stage of minutes) {
    const last = spans.at(-1);
    if (last?.stage === stage) last.minutes += 1;
    else spans.push({ stage, minutes: 1 });
  }
  return { start: night[0]!.start.slice(11), spans, said };
}

/** The night's minutes of each kind: the band's own, or the stages' once its person has corrected them. */
export function veepooNightMinutes(records: HealthRecord[]): { deep: number; light: number; rem: number; awake: number } {
  const stages = saidAwake(records).length > 0 ? veepooNightStages(records) : null;
  if (stages) {
    const of = (stage: Stage) => stages.spans.reduce((sum, s) => sum + (s.stage === stage ? s.minutes : 0), 0);
    return { deep: of('Profundo'), light: of('Ligero'), rem: of('REM'), awake: of('Despierto') };
  }
  const night = veepooNight(records);
  const total = (f: 'deep' | 'light' | 'rem' | 'awake' | 'awakeBefore') => night.reduce((sum, s) => sum + s[f], 0);
  return { deep: total('deep'), light: total('light'), rem: total('rem'), awake: total('awake') + total('awakeBefore') };
}
