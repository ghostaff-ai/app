import { describe, expect, it } from 'vitest';
import { detectActivities, effort, type HealthRecord, healthEvent, manualDailyMetrics, phantomPulse, recovery, type TrainingBlock, veepooDailyMetrics } from '../src/health';

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const blocks = (from: number, rows: [hr: number | null, steps: number, distance?: number][]): TrainingBlock[] =>
  rows.map(([hr, steps, distance], i) => ({ time: hhmm(from + i * 5), hr, steps, distance: distance ?? 0 }));

// What the H7 reported off the wrist on 2026-12-28 from 14:35, block by block.
const OFF_WRIST = [85, 89, 85, 86, 86, 86, 89, 86, 87, 85, 90, 89, 86, 88, 90, 86, 85, 86, 89, 86, 89, 86, 87, 88, 88, 87, 85, 90, 89, 85, 85, 87, 87, 89];
/** A real heart settling and drifting around the same level. */
const DRIFTING = [92, 92, 91, 91, 90, 89, 88, 87, 86, 85, 84, 84, 83, 83, 84, 85, 86, 87, 88, 89, 90, 90, 91, 91];

describe('the pulse a band makes up off the wrist', () => {
  it('is found in what the H7 really reported', () => {
    expect(phantomPulse(blocks(875, OFF_WRIST.map((h) => [h, 0]))).size).toBe(OFF_WRIST.length);
  });
  it('is not a pulse that drifts at the same level, nor a sleeping one', () => {
    expect(phantomPulse(blocks(600, DRIFTING.map((h) => [h, 0]))).size).toBe(0);
    expect(phantomPulse(blocks(60, OFF_WRIST.map((h) => [h - 32, 0]))).size).toBe(0);
  });
  it('is not one with steps, nor less than an hour', () => {
    expect(phantomPulse(blocks(600, OFF_WRIST.map((h) => [h, 40]))).size).toBe(0);
    expect(phantomPulse(blocks(600, OFF_WRIST.slice(0, 11).map((h) => [h, 0]))).size).toBe(0);
  });
  it('does not reach the daily metrics, whose steps stay', () => {
    const samples: HealthRecord[] = blocks(600, [[70, 100], ...OFF_WRIST.map((h): [number, number] => [h, 0])]).map((b) => ({
      kind: 'sample', externalId: b.time, startsAt: null, endsAt: null, payload: { date: '2026-12-28', time: b.time, heart_rate_bpm: b.hr, steps: b.steps },
    }));
    const m = Object.fromEntries(veepooDailyMetrics(samples).map((x) => [x.metric, x.value]));
    expect(m).toEqual({ avg_hr_bpm: 70, max_hr_bpm: 70, steps: 100 });
  });
});

describe('activities in the blocks', () => {
  it('a run, with a quiet block inside, and what it adds up to', () => {
    expect(detectActivities(blocks(1080, [[80, 50], [140, 800, 700], [null, 780, 690], [120, 100, 80], [150, 810, 720], [90, 0]]))).toEqual([
      { kind: 'running', start: '18:05', end: '18:25', minutes: 20, steps: 2490, distance_m: 2190, avg_hr_bpm: 137, max_hr_bpm: 150 },
    ]);
  });
  it('a walk needs 20 minutes and a high pulse 15', () => {
    const walk: [number, number] = [95, 500];
    expect(detectActivities(blocks(600, [walk, walk, walk]))).toEqual([]);
    expect(detectActivities(blocks(600, [walk, walk, walk, walk]))).toMatchObject([{ kind: 'walking', minutes: 20 }]);
    expect(detectActivities(blocks(600, [[130, 20], [135, 10], [128, 0]]))).toMatchObject([{ kind: 'other', minutes: 15 }]);
  });
  it('two sessions apart stay two, and one until midnight ends at 24:00', () => {
    const run: [number, number] = [150, 800];
    expect(detectActivities(blocks(600, [run, run, [80, 0], [80, 0], run, run]))).toHaveLength(2);
    expect(detectActivities(blocks(1430, [run, run]))[0]!.end).toBe('24:00');
  });
});

describe('our estimates', () => {
  const who = { restingHr: 50, maxHr: 190, sex: 'male' as const };
  it('effort: nothing from a quiet day, more with more time and pulse, never over 21', () => {
    expect(effort(blocks(600, [[70, 0], [80, 200], [null, 0]]), who)).toBe(0);
    const hour = effort(blocks(600, Array.from({ length: 12 }, (_, i): [number, number] => [146 + (i % 2) * 4, 800])), who);
    expect(hour).toBeGreaterThan(12);
    expect(hour).toBeLessThan(15);
    expect(effort(blocks(0, Array.from({ length: 288 }, (): [number, number] => [190, 800])), who)).toBe(21);
  });
  it('recovery: null before 14 nights, 50 on a usual one, up with a lower pulse and more sleep', () => {
    const before = Array.from({ length: 14 }, (_, i) => ({ restingHr: 54 + (i % 3), sleepMinutes: 420 + (i % 2) * 40 }));
    const usual = { restingHr: before.reduce((s, n) => s + n.restingHr, 0) / 14, sleepMinutes: 440 };
    expect(recovery(usual, before.slice(1))).toBeNull();
    expect(recovery(usual, before)).toBe(50);
    expect(recovery({ restingHr: 51, sleepMinutes: 480 }, before)!).toBeGreaterThan(80);
    expect(recovery({ restingHr: 60, sleepMinutes: 330 }, before)!).toBeLessThan(10);
  });
});

describe("Veepoo's sleep and kept workouts", () => {
  const sleep = (start: string, end: string, m: [number, number, number, number]): HealthRecord => ({
    kind: 'sleep', externalId: `sleep:${start}`, startsAt: null, endsAt: null,
    payload: { date: end.slice(0, 10), time: end.slice(11), start, end, deep_minutes: m[0], light_minutes: m[1], rem_minutes: m[2], awake_minutes: m[3] },
  });
  const night = sleep('2026-12-30 23:50', '2026-12-31 07:00', [90, 240, 70, 30]);
  const values = (rs: HealthRecord[]) => Object.fromEntries(veepooDailyMetrics(rs).map((x) => [x.metric, x.value]));

  it('the night is the longest stretch and those near it: awake in between, no nap, no earlier read of the same sleep', () => {
    const rs = [night, sleep('2026-12-31 07:40', '2026-12-31 08:40', [10, 40, 10, 0]), sleep('2026-12-31 16:00', '2026-12-31 16:40', [0, 40, 0, 0]), sleep('2026-12-30 23:55', '2026-12-31 05:00', [60, 200, 40, 5])];
    expect(values(rs)).toMatchObject({ sleep_minutes: 460, awake_minutes: 70, in_bed_minutes: 530, sleep_efficiency_pct: 86.8 });
  });
  it('resting pulse: the lowest half hour asleep, from two hours of readings', () => {
    const at = (n: number) => blocks(0, Array.from({ length: n }, (_, i): [number, number] => [i >= 10 && i < 16 ? 50 : 60, 0])).map((b): HealthRecord => ({
      kind: 'sample', externalId: b.time, startsAt: null, endsAt: null, payload: { date: '2026-12-31', time: b.time, heart_rate_bpm: b.hr, steps: 0 },
    }));
    expect(values([night, ...at(24)]).resting_hr_bpm).toBe(50);
    expect(values([night, ...at(23)]).resting_hr_bpm).toBeUndefined();
  });
  it('are events', () => {
    expect(healthEvent('veepoo', night)).toMatchObject({ kind: 'sleep', day: '2026-12-31', start: '2026-12-30 23:50', values: { sleep_minutes: 400, in_bed_minutes: 430 } });
    const w: HealthRecord = { kind: 'workout', externalId: 'w', startsAt: null, endsAt: null, payload: { date: '2026-12-31', start: '2026-12-31 18:00', end: '2026-12-31 18:40', minutes: 40, sport: 'fútbol' } };
    expect(healthEvent('manual', w)).toMatchObject({ kind: 'workout', sport: 'fútbol', values: { workout_minutes: 40 } });
    expect(manualDailyMetrics([w, { ...w, externalId: 'x' }]).map((m) => [m.metric, m.value])).toEqual([['workout_count', 2], ['workout_minutes', 80]]);
  });
});
