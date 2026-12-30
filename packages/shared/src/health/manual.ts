// Workouts a person confirmed or told their agent (`health_workout_save`): one source per space, provider `manual`.
// The payload carries its local day and times, as Veepoo's records do.

import { type DailyMetric, dailyMetric, type HealthRecord } from './metrics';

export const MANUAL_PROVIDER = 'manual';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function manualDailyMetrics(records: HealthRecord[]): DailyMetric[] {
  const days = new Map<string, { count: number; minutes: number }>();
  for (const r of records) {
    const { date, minutes } = r.payload;
    if (r.kind !== 'workout' || typeof date !== 'string' || !DAY.test(date) || typeof minutes !== 'number') continue;
    const d = days.get(date) ?? { count: 0, minutes: 0 };
    days.set(date, { count: d.count + 1, minutes: d.minutes + minutes });
  }
  return [...days].flatMap(([day, d]) => [dailyMetric(day, 'workout_count', d.count), dailyMetric(day, 'workout_minutes', d.minutes)]);
}
