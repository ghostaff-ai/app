// Veepoo bands' records, as the bridge app sends them (docs/plans/ongoing/band-bridge.md),
// and the daily metrics they give. Every record carries the band's local day and minute
// (`payload.date` «YYYY-MM-DD», `payload.time` «HH:MM»): that is the day it counts for.
//
// - `sample`: Veepoo's «original data», one every 5 or 10 minutes: `heart_rate_bpm`,
//   `steps`, `calories_kcal`, `distance_m`.
// - `rr`: one block of beat-to-beat intervals a minute: `rr_ms`, in the order the band
//   measured them, and `block`, the band's own number for it.
// - `sleep`: one stretch of sleep, counted the day it ends: `start` and `end` (local, «YYYY-MM-DD HH:MM») and its
//   minutes, `deep_minutes`, `light_minutes`, `rem_minutes` and `awake_minutes`.
//
// Per day:
// - `avg_hr_bpm` (rounded) and `max_hr_bpm` from the samples' non-zero heart rates (0 is
//   «not worn»), without the pulse the band makes up lying still (pulse.ts);
// - the sleep minutes: the day's longest stretch and those within two hours of it, with the time
//   between them as awake. A nap further away is an event, not part of the night;
// - `resting_hr_bpm`: the lowest half hour (six readings in a row) from 00:00 to waking up, from two hours of
//   readings on;
// - `steps`, `distance_m` and `energy_kj` (`calories_kcal` × 4.184, to 0.1) summed over the
//   samples that have them;
// - `hrv_ms` (to 0.1): the RMSSD of successive RR intervals from 00:00 to 06:59, like
//   Veepoo's own Lorenz plot and like Whoop's `hrv_ms`, an RMSSD in sleep. Successive means
//   next to each other in a block, or the last of a block and the first of the next one
//   when that block is from the same or the next minute (a gap, or an empty block, breaks
//   the chain). An interval outside 300–2,000 ms is noise, and so is a pair whose second
//   interval differs from the first by more than 20 %: neither counts. Fewer than 100
//   valid pairs, no value.
// A field that isn't a number is skipped, never read as 0.

import { type DailyMetric, dailyMetric, type HealthRecord, type MetricName } from './metrics';
import { mean, type PulseBlock, realPulse } from './pulse';

const KCAL_TO_KJ = 4.184;
const RR_MIN_MS = 300;
const RR_MAX_MS = 2000;
const RR_MAX_CHANGE = 0.2;
const HRV_MIN_PAIRS = 100;
/** The night's window: minutes from 00:00 up to, not including, 07:00. */
const NIGHT_END_MINUTE = 7 * 60;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function dayOf(r: HealthRecord): string | null {
  const d = r.payload.date;
  return typeof d === 'string' && DAY.test(d) ? d : null;
}

function minuteOf(r: HealthRecord): number | null {
  const m = typeof r.payload.time === 'string' ? TIME.exec(r.payload.time) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function groupByDay(records: HealthRecord[], kind: HealthRecord['kind']): Map<string, HealthRecord[]> {
  const out = new Map<string, HealthRecord[]>();
  for (const r of records) {
    if (r.kind !== kind) continue;
    const day = dayOf(r);
    if (day) out.set(day, [...(out.get(day) ?? []), r]);
  }
  return out;
}

/** The day's blocks by time, with only the pulse that is real. */
function pulseBlocks(samples: HealthRecord[]): PulseBlock[] {
  const blocks = samples
    .filter((s) => minuteOf(s) !== null)
    .map((s) => ({ time: s.payload.time as string, hr: num(s.payload.heart_rate_bpm) || null, steps: num(s.payload.steps) ?? null }))
    .sort((a, b) => a.time.localeCompare(b.time));
  return realPulse(blocks);
}

const SLEEP_FIELDS = ['deep_minutes', 'light_minutes', 'rem_minutes', 'awake_minutes'] as const;
const LOCAL = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/;
/** How far from the night's longest stretch another one still belongs to it. */
const SAME_NIGHT_MS = 2 * 3_600_000;
const RESTING_READINGS = 6;
const RESTING_MIN_READINGS = 24;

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

function sleepMetrics(day: string, records: HealthRecord[], samples: HealthRecord[]): DailyMetric[] {
  const night = veepooNight(records);
  if (night.length === 0) return [];
  const total = (f: 'deep' | 'light' | 'rem' | 'awake') => night.reduce((sum, s) => sum + s[f], 0);
  const awake = total('awake') + night.reduce((sum, s) => sum + s.awakeBefore, 0);
  const asleep = total('deep') + total('light') + total('rem');
  const inBed = asleep + awake;
  const out = [
    dailyMetric(day, 'sleep_minutes', asleep),
    dailyMetric(day, 'deep_sleep_minutes', total('deep')),
    dailyMetric(day, 'light_sleep_minutes', total('light')),
    dailyMetric(day, 'rem_sleep_minutes', total('rem')),
    dailyMetric(day, 'awake_minutes', awake),
    dailyMetric(day, 'in_bed_minutes', inBed),
  ];
  if (inBed > 0) out.push(dailyMetric(day, 'sleep_efficiency_pct', round1((100 * asleep) / inBed)));
  const asleepSince = night[0]!.start;
  const awakeAt = night.map((s) => s.end).sort().at(-1)!;
  const beats = pulseBlocks(samples)
    .filter((b) => b.hr !== null && `${day} ${b.time}` >= asleepSince && `${day} ${b.time}` < awakeAt)
    .map((b) => b.hr!);
  if (beats.length >= RESTING_MIN_READINGS) {
    const halfHours = beats.slice(RESTING_READINGS - 1).map((_, i) => mean(beats.slice(i, i + RESTING_READINGS)));
    out.push(dailyMetric(day, 'resting_hr_bpm', Math.round(Math.min(...halfHours))));
  }
  return out;
}

function sampleMetrics(day: string, samples: HealthRecord[]): DailyMetric[] {
  const out: DailyMetric[] = [];
  const beats = pulseBlocks(samples).map((b) => b.hr).filter((n): n is number => n !== null);
  if (beats.length > 0) {
    out.push(dailyMetric(day, 'avg_hr_bpm', Math.round(beats.reduce((a, b) => a + b, 0) / beats.length)));
    out.push(dailyMetric(day, 'max_hr_bpm', Math.max(...beats)));
  }
  const sum = (field: string): number | undefined => {
    const values = samples.map((s) => num(s.payload[field])).filter((n): n is number => n !== undefined);
    return values.length > 0 ? values.reduce((a, b) => a + b, 0) : undefined;
  };
  const totals: [MetricName, number | undefined][] = [
    ['steps', sum('steps')],
    ['distance_m', sum('distance_m')],
    ['energy_kj', (() => {
      const kcal = sum('calories_kcal');
      return kcal === undefined ? undefined : round1(kcal * KCAL_TO_KJ);
    })()],
  ];
  for (const [metric, value] of totals) if (value !== undefined) out.push(dailyMetric(day, metric, value));
  return out;
}

/** The night's RR blocks in order, each as its minute and its intervals. */
function nightBlocks(blocks: HealthRecord[]): { minute: number; rr: (number | undefined)[] }[] {
  return blocks
    .map((r) => ({ minute: minuteOf(r), block: num(r.payload.block) ?? 0, rr: Array.isArray(r.payload.rr_ms) ? r.payload.rr_ms.map(num) : [] }))
    .filter((b): b is { minute: number; block: number; rr: (number | undefined)[] } => b.minute !== null && b.minute < NIGHT_END_MINUTE)
    .sort((a, b) => a.minute - b.minute || a.block - b.block);
}

const validInterval = (n: number | undefined): n is number => n !== undefined && n >= RR_MIN_MS && n <= RR_MAX_MS;

/** RMSSD of one day's night: its valid successive pairs, or undefined below the minimum. */
function nightRmssd(blocks: HealthRecord[]): number | undefined {
  const diffs: number[] = [];
  let previous: { minute: number; last: number | undefined } | null = null;
  for (const b of nightBlocks(blocks)) {
    // The chain carries over from the previous block only when no minute is missing between them.
    let last: number | undefined = previous && b.minute - previous.minute <= 1 ? previous.last : undefined;
    for (const rr of b.rr) {
      if (validInterval(last) && validInterval(rr) && Math.abs(rr - last) <= RR_MAX_CHANGE * last) diffs.push(rr - last);
      last = rr;
    }
    // A block with no intervals is a minute with no beats: nothing chains across it.
    previous = { minute: b.minute, last: b.rr.length > 0 ? last : undefined };
  }
  if (diffs.length < HRV_MIN_PAIRS) return undefined;
  return round1(Math.sqrt(diffs.reduce((sum, d) => sum + d * d, 0) / diffs.length));
}

export function veepooDailyMetrics(records: HealthRecord[]): DailyMetric[] {
  const out: DailyMetric[] = [];
  const samplesByDay = groupByDay(records, 'sample');
  for (const [day, samples] of samplesByDay) out.push(...sampleMetrics(day, samples));
  for (const [day, sleeps] of groupByDay(records, 'sleep')) out.push(...sleepMetrics(day, sleeps, samplesByDay.get(day) ?? []));
  for (const [day, blocks] of groupByDay(records, 'rr')) {
    const hrv = nightRmssd(blocks);
    if (hrv !== undefined) out.push(dailyMetric(day, 'hrv_ms', hrv));
  }
  return out.sort((a, b) => (a.day + a.metric).localeCompare(b.day + b.metric));
}
