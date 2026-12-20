import type { Limits } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { creditSpareOf, SPARE, spareOf } from '../src/spareCredit';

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

  it('what cannot be known is not spare: no reading, or an unknown use, reset or reading time', () => {
    expect(spareOf(null, NOW)).toMatchObject({ spare: false, why: 'no_reading' });
    expect(spareOf({}, NOW)).toMatchObject({ spare: false, why: 'no_reading' });
    expect(spareOf(reading(null), NOW)).toMatchObject({ spare: false, why: 'no_reading' });
    expect(spareOf(reading(0.36, { sevenDay: { utilization: 0.36, resetsAt: null, status: 'allowed' } }), NOW)).toMatchObject({ spare: false, why: 'no_reading' });
    expect(spareOf(reading(0.36, { readAt: undefined }), NOW)).toMatchObject({ spare: false, why: 'no_reading' });
  });

  it('takes a week as used at its even pace since an old reading: a subscription nobody uses still has spare', () => {
    // 0.36 read two days ago, with 0.744 of the week gone by now: as if 0.36 + 2/7 used.
    const v = spareOf(reading(0.36, { readAt: '2026-12-05T10:00:00.000Z' }), NOW);
    expect(v.used).toBeCloseTo(0.36 + 2 / 7, 5);
    expect(v).toMatchObject({ spare: false, why: 'on_pace' });
    expect(spareOf(reading(0.1, { readAt: '2026-12-05T10:00:00.000Z' }), NOW).spare).toBe(true);
    // Not yet old: the reading as it is.
    expect(spareOf(reading(0.36, { readAt: '2026-12-07T04:01:00.000Z' }), NOW).used).toBe(0.36);
  });

  it('a week that reset unread gets an extra run to find out, once a fifth of it has gone by', () => {
    const old = reading(0.9, { readAt: '2026-12-09T04:00:00.000Z' });
    expect(spareOf(old, new Date('2026-12-09T05:30:00Z'))).toMatchObject({ spare: false, why: 'new_week' });
    expect(spareOf(old, new Date('2026-12-10T14:00:00Z'))).toMatchObject({ spare: false, why: 'new_week' }); // 33 h: 0.196
    expect(spareOf(old, new Date('2026-12-10T15:00:00Z'))).toMatchObject({ spare: true, used: 0 }); // 34 h: 0.202
    // Weeks later, by the week then going.
    expect(spareOf(old, new Date('2026-12-16T06:00:00Z'))).toMatchObject({ spare: false, why: 'new_week' });
  });
});

describe('spare monthly credit on a key: the month spent evenly', () => {
  // 2026-12-07 10:00 UTC in a month from 2026-11-20 10:00 to 2026-12-20 10:00: 17 of 30 days gone.
  const credit = (usedUsd: number) => ({ usd: 200, renewsAt: '2026-11-20T10:00:00Z', usedUsd });
  const gone = 17 / 30;

  it('spares what the month has gone by and the key has not spent, past the margin', () => {
    const v = creditSpareOf(credit(40), NOW);
    expect(v).toMatchObject({ spare: true, used: 0.2 });
    expect(v.budget).toBeCloseTo(gone, 5);
  });

  it('keeps the margin, and stops once the credit is spent, with no ceiling below it', () => {
    expect(creditSpareOf(credit(200 * (gone - SPARE.margin) + 1), NOW)).toMatchObject({ spare: false, why: 'on_pace' });
    expect(creditSpareOf(credit(200 * (gone - SPARE.margin) - 1), NOW).spare).toBe(true);
    expect(creditSpareOf(credit(200), NOW)).toMatchObject({ spare: false, why: 'at_limit' });
    // An hour before it renews, 85% spent: spare, where a subscription's week would stop there.
    expect(creditSpareOf({ usd: 200, renewsAt: '2026-11-07T11:00:00Z', usedUsd: 170 }, NOW).spare).toBe(true);
  });
});
