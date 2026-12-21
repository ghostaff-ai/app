// A band's events, sleeps and workouts, in one shape whatever the maker (docs/plans/ongoing/wearables.md, Readers):
// what `health_events` reads back. Each comes from one stored record (`health.records`) of a maker that has them;
// only Whoop does today. Veepoo's bridge sends samples and RR blocks, not sleeps nor workouts.
//
// Times are the record's own local time, «YYYY-MM-DD HH:MM», and its day the one its daily metrics count it for
// (whoop.ts): a sleep the day it ends, a workout the day it starts. Values use the daily metrics' names and units
// (METRICS); a value the maker didn't give is left out, never a 0.

import type { HealthRecord, MetricName } from './metrics';

export const EVENT_KINDS = ['sleep', 'workout'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface HealthEvent {
  kind: EventKind;
  /** The maker it came from (`whoop`). */
  source: string;
  /** The day it counts for, in its own time zone. */
  day: string;
  /** Its own local time, «YYYY-MM-DD HH:MM». */
  start: string;
  end: string | null;
  /** Whether the maker scored it; one that isn't has no values. */
  scored: boolean;
  nap?: boolean;
  /** A workout's sport, as the maker names it. */
  sport?: string;
  values: Partial<Record<MetricName, number>>;
  /** A workout's minutes in each heart-rate zone, from zone 0 up. */
  zoneMinutes?: number[];
}

type Obj = Record<string, unknown>;

const MINUTE = 60_000;
const ZONES = ['zone_zero_milli', 'zone_one_milli', 'zone_two_milli', 'zone_three_milli', 'zone_four_milli', 'zone_five_milli'];

/** The event kinds each maker's records give. */
const MAKER_KINDS: Record<string, readonly EventKind[]> = { whoop: EVENT_KINDS };

/** Which event kinds a maker's stored records give; none for a maker without them (Veepoo). */
export function eventKindsOf(provider: string): readonly EventKind[] {
  return MAKER_KINDS[provider] ?? [];
}

/** The makers whose stored records give events of `kind`. */
export function makersWith(kind: EventKind): string[] {
  return Object.keys(MAKER_KINDS).filter((m) => MAKER_KINDS[m]!.includes(kind));
}

function obj(v: unknown): Obj {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Minutes east of UTC from «+01:00» / «-05:00»; 0 when absent or odd. */
function offsetMinutes(offset: unknown): number {
  const m = typeof offset === 'string' ? /^([+-])(\d{2}):?(\d{2})$/.exec(offset) : null;
  if (!m) return 0;
  const mins = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -mins : mins;
}

/** «YYYY-MM-DD HH:MM» in the record's own time zone. */
function local(iso: string, offset: unknown): string {
  const t = Date.parse(iso) + offsetMinutes(offset) * MINUTE;
  return new Date(t).toISOString().slice(0, 16).replace('T', ' ');
}

function put(values: HealthEvent['values'], metric: MetricName, value: number | undefined) {
  if (value !== undefined) values[metric] = value;
}

function whoopSleep(r: HealthRecord): HealthEvent | null {
  const p = r.payload;
  if (!r.startsAt || !r.endsAt) return null;
  const scored = p.score_state === 'SCORED';
  const values: HealthEvent['values'] = {};
  if (scored) {
    const s = obj(p.score);
    const st = obj(s.stage_summary);
    const minutes = (field: string) => {
      const v = num(st[field]);
      return v === undefined ? undefined : Math.round(v / MINUTE);
    };
    const light = num(st.total_light_sleep_time_milli);
    const deep = num(st.total_slow_wave_sleep_time_milli);
    const rem = num(st.total_rem_sleep_time_milli);
    put(values, 'sleep_minutes', light !== undefined && deep !== undefined && rem !== undefined ? Math.round((light + deep + rem) / MINUTE) : undefined);
    put(values, 'in_bed_minutes', minutes('total_in_bed_time_milli'));
    put(values, 'light_sleep_minutes', minutes('total_light_sleep_time_milli'));
    put(values, 'deep_sleep_minutes', minutes('total_slow_wave_sleep_time_milli'));
    put(values, 'rem_sleep_minutes', minutes('total_rem_sleep_time_milli'));
    put(values, 'awake_minutes', minutes('total_awake_time_milli'));
    put(values, 'sleep_performance_pct', num(s.sleep_performance_percentage));
    put(values, 'sleep_efficiency_pct', num(s.sleep_efficiency_percentage));
    put(values, 'respiratory_rate', num(s.respiratory_rate));
  }
  return {
    kind: 'sleep',
    source: 'whoop',
    day: local(r.endsAt, p.timezone_offset).slice(0, 10),
    start: local(r.startsAt, p.timezone_offset),
    end: local(r.endsAt, p.timezone_offset),
    scored,
    nap: p.nap === true,
    values,
  };
}

function whoopWorkout(r: HealthRecord): HealthEvent | null {
  const p = r.payload;
  if (!r.startsAt) return null;
  const scored = p.score_state === 'SCORED';
  const values: HealthEvent['values'] = {};
  let zoneMinutes: number[] | undefined;
  if (r.endsAt) put(values, 'workout_minutes', Math.round((Date.parse(r.endsAt) - Date.parse(r.startsAt)) / MINUTE));
  if (scored) {
    const s = obj(p.score);
    const strain = num(s.strain);
    const kj = num(s.kilojoule);
    put(values, 'strain', strain === undefined ? undefined : round1(strain));
    put(values, 'avg_hr_bpm', num(s.average_heart_rate));
    put(values, 'max_hr_bpm', num(s.max_heart_rate));
    put(values, 'energy_kj', kj === undefined ? undefined : round1(kj));
    put(values, 'distance_m', num(s.distance_meter));
    const zones = obj(s.zone_durations);
    const each = ZONES.map((z) => num(zones[z]));
    if (each.every((v) => v !== undefined)) zoneMinutes = (each as number[]).map((v) => round1(v / MINUTE));
  }
  const sport = typeof p.sport_name === 'string' && p.sport_name ? p.sport_name : undefined;
  return {
    kind: 'workout',
    source: 'whoop',
    day: local(r.startsAt, p.timezone_offset).slice(0, 10),
    start: local(r.startsAt, p.timezone_offset),
    end: r.endsAt ? local(r.endsAt, p.timezone_offset) : null,
    scored,
    ...(sport ? { sport } : {}),
    values,
    ...(zoneMinutes ? { zoneMinutes } : {}),
  };
}

/** The event a stored record is, or null when it is none (another kind, a maker without events, no start). */
export function healthEvent(provider: string, record: HealthRecord): HealthEvent | null {
  if (provider !== 'whoop') return null;
  if (record.kind === 'sleep') return whoopSleep(record);
  if (record.kind === 'workout') return whoopWorkout(record);
  return null;
}

