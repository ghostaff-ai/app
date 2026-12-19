import { describe, expect, it } from 'vitest';
import { type DailyMetric, type HealthRecord, METRICS, veepooDailyMetrics } from '../src/health';

function sample(date: string, time: string, fields: Record<string, unknown>): HealthRecord {
  return { kind: 'sample', externalId: `sample:${date}T${time}`, startsAt: null, endsAt: null, payload: { date, time, ...fields } };
}

function rr(date: string, time: string, rrMs: unknown[], block = 0): HealthRecord {
  return { kind: 'rr', externalId: `rr:${date}T${time}:${block}`, startsAt: null, endsAt: null, payload: { date, time, block, rr_ms: rrMs } };
}

const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Blocks of `perBlock` intervals alternating 1000 and 1000 + step ms, one a minute from `from`. */
function night(date: string, from: number, blocks: number, perBlock: number, step = 20): HealthRecord[] {
  return Array.from({ length: blocks }, (_, i) =>
    rr(date, hhmm(from + i), Array.from({ length: perBlock }, (_, j) => ((i * perBlock + j) % 2 === 0 ? 1000 : 1000 + step))),
  );
}

const find = (ms: DailyMetric[], day: string, metric: string) => ms.find((m) => m.day === day && m.metric === metric)?.value;

describe('Veepoo daily metrics', () => {
  it('heart rate from the non-zero samples, totals summed, calories into kJ', () => {
    const ms = veepooDailyMetrics([
      sample('2026-12-19', '10:00', { heart_rate_bpm: 60, steps: 100, calories_kcal: 4, distance_m: 80 }),
      sample('2026-12-19', '10:05', { heart_rate_bpm: 0, steps: 0, calories_kcal: 0, distance_m: 0 }),
      sample('2026-12-19', '10:10', { heart_rate_bpm: 71, steps: 20, calories_kcal: 1.5, distance_m: 15 }),
    ]);
    expect(ms).toEqual([
      { day: '2026-12-19', metric: 'avg_hr_bpm', value: 66, unit: 'bpm' },
      { day: '2026-12-19', metric: 'distance_m', value: 95, unit: 'm' },
      { day: '2026-12-19', metric: 'energy_kj', value: 23, unit: 'kJ' },
      { day: '2026-12-19', metric: 'max_hr_bpm', value: 71, unit: 'bpm' },
      { day: '2026-12-19', metric: 'steps', value: 120, unit: 'count' },
    ]);
    for (const m of ms) expect(m.unit).toBe(METRICS[m.metric].unit);
  });

  it('each record counts for its own payload date, whatever its startsAt', () => {
    const ms = veepooDailyMetrics([
      { ...sample('2026-12-18', '23:55', { steps: 10 }), startsAt: '2026-12-18T22:55:00Z' },
      { ...sample('2026-12-19', '00:05', { steps: 5 }), startsAt: '2026-12-18T23:05:00Z' },
    ]);
    expect(find(ms, '2026-12-18', 'steps')).toBe(10);
    expect(find(ms, '2026-12-19', 'steps')).toBe(5);
  });

  it('a field that is missing or not a number gives no row, never a 0', () => {
    const ms = veepooDailyMetrics([sample('2026-12-19', '10:00', { heart_rate_bpm: 0, steps: '12', calories_kcal: null })]);
    expect(ms).toEqual([]);
  });

  it('a record without a valid date is skipped', () => {
    expect(veepooDailyMetrics([sample('19/12/2026', '10:00', { steps: 10 })])).toEqual([]);
  });

  it('hrv_ms is the RMSSD of successive intervals across consecutive minutes', () => {
    // 11 blocks of 10 intervals chained: 109 pairs, each differing by 20 ms.
    const ms = veepooDailyMetrics(night('2026-12-19', 3 * 60, 11, 10));
    expect(find(ms, '2026-12-19', 'hrv_ms')).toBe(20);
  });

  it('computes RMSSD as the root of the mean squared difference', () => {
    // Pairs alternate +20 / -20 with one +40 jump: chain 1000, 1020, 1000, …, then 1040.
    const intervals = [...Array.from({ length: 101 }, (_, j) => (j % 2 === 0 ? 1000 : 1020)), 1040];
    const ms = veepooDailyMetrics([rr('2026-12-19', '02:00', intervals)]);
    const expected = Math.sqrt((100 * 20 ** 2 + 40 ** 2) / 101);
    expect(find(ms, '2026-12-19', 'hrv_ms')).toBe(Math.round(expected * 10) / 10);
  });

  it('needs 100 valid pairs', () => {
    // 10 blocks of 10 chained: 99 pairs.
    expect(find(veepooDailyMetrics(night('2026-12-19', 60, 10, 10)), '2026-12-19', 'hrv_ms')).toBeUndefined();
    // 10 blocks of 11 chained: 109 pairs.
    expect(find(veepooDailyMetrics(night('2026-12-19', 60, 10, 11)), '2026-12-19', 'hrv_ms')).toBe(20);
  });

  /** Alternating 1000 / 1020 ms, starting with `first`. */
  const alternating = (n: number, first: 1000 | 1020) => Array.from({ length: n }, (_, j) => ((j % 2 === 0) === (first === 1000) ? 1000 : 1020));

  it('a missing minute breaks the chain', () => {
    // 51 + 50 intervals: 100 pairs when the blocks are consecutive, 99 a minute apart.
    const a = rr('2026-12-19', '01:00', alternating(51, 1000));
    expect(find(veepooDailyMetrics([a, rr('2026-12-19', '01:01', alternating(50, 1020))]), '2026-12-19', 'hrv_ms')).toBe(20);
    expect(find(veepooDailyMetrics([a, rr('2026-12-19', '01:02', alternating(50, 1020))]), '2026-12-19', 'hrv_ms')).toBeUndefined();
  });

  it('an empty block breaks the chain too', () => {
    const records = [rr('2026-12-19', '01:00', alternating(51, 1000)), rr('2026-12-19', '01:01', []), rr('2026-12-19', '01:02', alternating(50, 1020))];
    expect(find(veepooDailyMetrics(records), '2026-12-19', 'hrv_ms')).toBeUndefined();
  });

  it('orders blocks by minute then block number, whatever order they come in', () => {
    const records = night('2026-12-19', 120, 11, 10).reverse();
    expect(find(veepooDailyMetrics(records), '2026-12-19', 'hrv_ms')).toBe(20);
  });

  it('only the night counts: 00:00 to 06:59', () => {
    expect(find(veepooDailyMetrics(night('2026-12-19', 7 * 60, 11, 10)), '2026-12-19', 'hrv_ms')).toBeUndefined();
    expect(find(veepooDailyMetrics(night('2026-12-19', 6 * 60 + 49, 11, 10)), '2026-12-19', 'hrv_ms')).toBe(20);
    expect(find(veepooDailyMetrics(night('2026-12-19', 6 * 60 + 50, 11, 10)), '2026-12-19', 'hrv_ms')).toBeUndefined();
  });

  it('drops intervals outside 300–2,000 ms and pairs that change by more than 20 %', () => {
    const base = Array.from({ length: 101 }, (_, j) => (j % 2 === 0 ? 1000 : 1020));
    expect(find(veepooDailyMetrics([rr('2026-12-19', '02:00', base)]), '2026-12-19', 'hrv_ms')).toBe(20);
    // One interval out of range takes out the two pairs it is in.
    const noisy = [...base.slice(0, 50), 2500, ...base.slice(50)];
    expect(find(veepooDailyMetrics([rr('2026-12-19', '02:00', noisy)]), '2026-12-19', 'hrv_ms')).toBeUndefined();
    // A jump of 23 % takes out its own pair only: the pair after it, back down by 19 % of the jump, counts.
    const jump = [...base, 1020 * 1.21, ...base];
    const ms = veepooDailyMetrics([rr('2026-12-19', '02:00', jump)]);
    const back = 1020 * 1.21 - 1000;
    expect(find(ms, '2026-12-19', 'hrv_ms')).toBe(Math.round(Math.sqrt((200 * 400 + back ** 2) / 201) * 10) / 10);
    // The change is measured against the pair's first interval: 2000 → 1600 (exactly 20 %) counts,
    // 1600 → 2000 (25 %) doesn't, so half of 100 pairs are left, too few.
    const edges = Array.from({ length: 101 }, (_, j) => (j % 2 === 0 ? 2000 : 1600));
    expect(find(veepooDailyMetrics([rr('2026-12-19', '02:00', edges)]), '2026-12-19', 'hrv_ms')).toBeUndefined();
    // 2,000 ms itself is still a valid interval.
    const top = Array.from({ length: 101 }, (_, j) => (j % 2 === 0 ? 1700 : 2000));
    expect(find(veepooDailyMetrics([rr('2026-12-19', '02:00', top)]), '2026-12-19', 'hrv_ms')).toBe(300);
  });

  it('a non-number interval breaks the chain like noise', () => {
    const base = Array.from({ length: 101 }, (_, j) => (j % 2 === 0 ? 1000 : 1020));
    expect(find(veepooDailyMetrics([rr('2026-12-19', '02:00', [...base.slice(0, 50), 'x', ...base.slice(50)])]), '2026-12-19', 'hrv_ms')).toBeUndefined();
  });

  it('a device record gives nothing', () => {
    expect(veepooDailyMetrics([{ kind: 'device', externalId: 'device:x', startsAt: null, endsAt: null, payload: { model: 'G band' } }])).toEqual([]);
  });
});
