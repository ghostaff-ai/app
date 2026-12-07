import type { Limits } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { SPARE, spareOf } from '../src/spareCredit';

// 2026-12-07 10:00 UTC, with a week that resets on 2026-12-09 at 05:00: 43 of its 168 hours left,
// so 125/168 = 0.744 of it gone by, the budget so far.
const NOW = new Date('2026-12-07T10:00:00Z');
const RESETS = '2026-12-09T05:00:00.000Z';
const reading = (used: number | null, over: Partial<Limits> = {}): Limits => ({
  sevenDay: { utilization: used, resetsAt: RESETS, status: 'allowed' },
  fiveHour: { utilization: 0.1, resetsAt: '2026-12-07T13:00:00.000Z', status: 'allowed' },
  readAt: '2026-12-07T09:00:00.000Z',
  ...over,
});

describe('spare weekly use: the week spent evenly, day by day', () => {
  it('spares what the week has gone by and the subscription has not used, past the margin', () => {
    const v = spareOf(reading(0.36), NOW);
    expect(v.spare).toBe(true);
    expect(v.budget).toBeCloseTo(125 / 168, 5);
    expect(v.used).toBe(0.36);
  });

  it('keeps the margin for people: on pace, or less than 10 points behind it, spares nothing', () => {
    expect(spareOf(reading(0.75), NOW)).toMatchObject({ spare: false, why: 'on_pace' });
    expect(spareOf(reading(125 / 168 - SPARE.margin + 0.001), NOW)).toMatchObject({ spare: false, why: 'on_pace' });
    expect(spareOf(reading(125 / 168 - SPARE.margin - 0.001), NOW).spare).toBe(true);
  });

  it('early in the week there is little to spare yet', () => {
    // Six hours into the week: 6/168 gone by, nothing used, under the margin.
    expect(spareOf(reading(0, { readAt: '2026-12-02T10:00:00.000Z', sevenDay: { utilization: 0, resetsAt: '2026-12-09T05:00:00.000Z', status: 'allowed' } }), new Date('2026-12-02T11:00:00Z'))).toMatchObject({
      spare: false,
      why: 'on_pace',
    });
  });

  it('never spares a week past its ceiling, nor while the 5-hour window is half used or a limit is reached', () => {
    // Late in the week, 0.86 used with 0.99 gone by: behind, but past the ceiling.
    const late = new Date('2026-12-09T03:00:00Z');
    expect(spareOf(reading(0.86, { readAt: '2026-12-09T02:00:00.000Z' }), late)).toMatchObject({ spare: false, why: 'week_high' });
    expect(spareOf(reading(0.36, { fiveHour: { utilization: 0.5, resetsAt: '2026-12-07T13:00:00.000Z', status: 'allowed' } }), NOW)).toMatchObject({
      spare: false,
      why: 'five_hour',
    });
    expect(spareOf(reading(0.36, { fiveHour: { utilization: 1, resetsAt: '2026-12-07T13:00:00.000Z', status: 'rejected' } }), NOW)).toMatchObject({
      spare: false,
      why: 'at_limit',
    });
  });

  it('a 5-hour window that has reset since its reading counts as empty', () => {
    expect(spareOf(reading(0.36, { fiveHour: { utilization: 0.9, resetsAt: '2026-12-07T09:30:00.000Z', status: 'rejected' } }), NOW).spare).toBe(true);
  });

  it('what cannot be known is not spare: no reading, an unknown use or reset, an old reading, a week already reset', () => {
    expect(spareOf(null, NOW)).toMatchObject({ spare: false, why: 'no_reading' });
    expect(spareOf({}, NOW)).toMatchObject({ spare: false, why: 'no_reading' });
    expect(spareOf(reading(null), NOW)).toMatchObject({ spare: false, why: 'no_reading' });
    expect(spareOf(reading(0.36, { sevenDay: { utilization: 0.36, resetsAt: null, status: 'allowed' } }), NOW)).toMatchObject({ spare: false, why: 'no_reading' });
    expect(spareOf(reading(0.36, { readAt: undefined }), NOW)).toMatchObject({ spare: false, why: 'stale' });
    expect(spareOf(reading(0.36, { readAt: '2026-12-07T03:59:00.000Z' }), NOW)).toMatchObject({ spare: false, why: 'stale' });
    expect(spareOf(reading(0.36, { readAt: '2026-12-07T04:01:00.000Z' }), NOW).spare).toBe(true);
    const afterReset = new Date('2026-12-09T05:30:00Z');
    expect(spareOf(reading(0.1, { readAt: '2026-12-09T04:00:00.000Z' }), afterReset)).toMatchObject({ spare: false, why: 'new_week' });
  });
});
