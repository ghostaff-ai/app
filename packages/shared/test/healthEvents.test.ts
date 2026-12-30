import { describe, expect, it } from 'vitest';
import { EVENT_KINDS, eventKindsOf, type HealthRecord, healthEvent, makersWith } from '../src/health';

const H = 3_600_000;
const M = 60_000;

function whoopSleep(over: Record<string, unknown> = {}): HealthRecord {
  const payload = {
    id: 'a',
    start: '2026-11-09T22:41:00.000Z',
    end: '2026-11-10T06:32:00.000Z',
    timezone_offset: '+01:00',
    nap: false,
    score_state: 'SCORED',
    score: {
      stage_summary: {
        total_in_bed_time_milli: 7 * H + 51 * M,
        total_awake_time_milli: 35 * M,
        total_light_sleep_time_milli: 3 * H + 10 * M,
        total_slow_wave_sleep_time_milli: 1 * H + 40 * M,
        total_rem_sleep_time_milli: 2 * H + 12 * M,
      },
      respiratory_rate: 15.2,
      sleep_performance_percentage: 90,
      sleep_efficiency_percentage: 92,
    },
    ...over,
  };
  return { kind: 'sleep', externalId: 'a', startsAt: payload.start as string, endsAt: payload.end as string, payload };
}

function whoopWorkout(over: Record<string, unknown> = {}): HealthRecord {
  const payload = {
    id: 'w',
    start: '2026-11-19T17:50:00.260Z',
    end: '2026-11-19T18:04:59.760Z',
    timezone_offset: '+01:00',
    sport_name: 'activity',
    score_state: 'SCORED',
    score: {
      strain: 4.349638,
      average_heart_rate: 102,
      max_heart_rate: 128,
      kilojoule: 181.52579,
      distance_meter: null,
      zone_durations: { zone_zero_milli: 666000, zone_one_milli: 232000, zone_two_milli: 0, zone_three_milli: 0, zone_four_milli: 0, zone_five_milli: 0 },
    },
    ...over,
  };
  return { kind: 'workout', externalId: 'w', startsAt: payload.start as string, endsAt: payload.end as string, payload };
}

describe('health events', () => {
  it('a Whoop sleep counts for the local day it ends, with its stages in minutes', () => {
    expect(healthEvent('whoop', whoopSleep())).toEqual({
      kind: 'sleep',
      source: 'whoop',
      day: '2026-11-10',
      start: '2026-11-09 23:41',
      end: '2026-11-10 07:32',
      scored: true,
      nap: false,
      values: {
        sleep_minutes: 422,
        in_bed_minutes: 471,
        light_sleep_minutes: 190,
        deep_sleep_minutes: 100,
        rem_sleep_minutes: 132,
        awake_minutes: 35,
        sleep_performance_pct: 90,
        sleep_efficiency_pct: 92,
        respiratory_rate: 15.2,
      },
    });
  });

  it('a nap says so, and an unscored sleep has no values', () => {
    expect(healthEvent('whoop', whoopSleep({ nap: true }))?.nap).toBe(true);
    const unscored = healthEvent('whoop', whoopSleep({ score_state: 'PENDING_SCORE', score: null }));
    expect(unscored?.scored).toBe(false);
    expect(unscored?.values).toEqual({});
  });

  it('a Whoop workout counts for the local day it starts, with its zones; a missing value is left out, never a 0', () => {
    expect(healthEvent('whoop', whoopWorkout())).toEqual({
      kind: 'workout',
      source: 'whoop',
      day: '2026-11-19',
      start: '2026-11-19 18:50',
      end: '2026-11-19 19:04',
      scored: true,
      sport: 'activity',
      values: { workout_minutes: 15, strain: 4.3, avg_hr_bpm: 102, max_hr_bpm: 128, energy_kj: 181.5 },
      zoneMinutes: [11.1, 3.9, 0, 0, 0, 0],
    });
  });

  it('a negative offset moves the day back', () => {
    const e = healthEvent('whoop', whoopWorkout({ start: '2026-11-20T02:00:00Z', end: '2026-11-20T03:00:00Z', timezone_offset: '-05:00' }));
    expect(e?.day).toBe('2026-11-19');
    expect(e?.start).toBe('2026-11-19 21:00');
  });

  it('nothing for a record it cannot read: another kind, another maker, or no start', () => {
    expect(healthEvent('whoop', { kind: 'cycle', externalId: 'c', startsAt: '2026-11-10T00:00:00Z', endsAt: null, payload: {} })).toBeNull();
    expect(healthEvent('veepoo', { ...whoopSleep() })).toBeNull();
    expect(healthEvent('whoop', { ...whoopSleep(), startsAt: null })).toBeNull();
  });

  it('which makers give which events', () => {
    expect(EVENT_KINDS).toEqual(['sleep', 'workout']);
    expect(eventKindsOf('whoop')).toEqual(['sleep', 'workout']);
    expect(eventKindsOf('veepoo')).toEqual(['sleep']);
    expect(eventKindsOf('manual')).toEqual(['workout']);
    expect(eventKindsOf('garmin')).toEqual([]);
    expect(makersWith('sleep')).toEqual(['whoop', 'veepoo']);
    expect(makersWith('workout')).toEqual(['whoop', 'manual']);
  });
});
