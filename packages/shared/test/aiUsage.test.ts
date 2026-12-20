import { describe, expect, it } from 'vitest';
import { aiPickFrom, atLimit, creditPace, creditPeriod, estimateCostUsd, freshWindow, weeklyUseScore, limitsFromEvent, limitsFromRow, limitsToRow, madridMonth, mergeLimits, spendUse, summarizeUsage, type AiUsageDay } from '../src/aiUsage';

// The line Claude Code 2.1.330 wrote on 2026-11-22, session id left out.
const EVENT = {
  type: 'rate_limit_event',
  rate_limit_info: {
    status: 'allowed_warning',
    resetsAt: 1795582800,
    rateLimitType: 'seven_day',
    utilization: 0.98,
    overageStatus: 'rejected',
    isUsingOverage: false,
    surpassedThreshold: 0.75,
    unifiedWindows: {
      five_hour: { utilization: 0.63, resetsAt: 1795363200, status: 'allowed' },
      seven_day: { utilization: 0.98, resetsAt: 1795582800, status: 'allowed_warning', surpassedThreshold: 0.75 },
    },
  },
};

describe('a subscription’s limits', () => {
  const now = new Date('2026-11-22T12:00:00Z');

  it('come from Claude Code’s rate_limit_event, both windows', () => {
    expect(limitsFromEvent(EVENT, now)).toEqual({
      fiveHour: { utilization: 0.63, resetsAt: '2026-11-22T16:00:00.000Z', status: 'allowed' },
      sevenDay: { utilization: 0.98, resetsAt: '2026-11-25T05:00:00.000Z', status: 'allowed_warning' },
      readAt: now.toISOString(),
    });
  });

  it('without the windows, the one the event is about; anything else is not limits', () => {
    const one = { type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'five_hour', utilization: 0.2, resetsAt: 1795363200, status: 'allowed' } };
    expect(limitsFromEvent(one, now)?.fiveHour?.utilization).toBe(0.2);
    expect(limitsFromEvent({ type: 'result' }, now)).toBeNull();
    expect(limitsFromEvent({ type: 'rate_limit_event', rate_limit_info: {} }, now)).toBeNull();
  });

  it('round-trip through the database row, and later windows win', () => {
    const l = limitsFromEvent(EVENT, now)!;
    expect(limitsFromRow(limitsToRow(l))).toEqual(l);
    const later = { fiveHour: { utilization: 0.7, resetsAt: null, status: 'allowed' } };
    expect(mergeLimits(l, later)).toMatchObject({ fiveHour: later.fiveHour, sevenDay: l.sevenDay });
  });

  it('at a limit only while it has not reset', () => {
    const rejected = { sevenDay: { utilization: 1, resetsAt: '2026-11-23T00:00:00Z', status: 'rejected' } };
    expect(atLimit(rejected, now)).toBe(true);
    expect(atLimit(rejected, new Date('2026-11-23T00:00:01Z'))).toBe(false);
    expect(atLimit(limitsFromEvent(EVENT, now), now)).toBe(false);
    expect(atLimit(null, now)).toBe(false);
  });
});

describe('what an account cost', () => {
  it('at list price, cache writes at 1.25× the input price and reads at the model’s own', () => {
    expect(estimateCostUsd('claude-opus-5-5', { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 })).toBe(4 + 20 + 0.2 + 5);
    expect(estimateCostUsd('claude-sonnet-5-5', { input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 0 })).toBe(0.1);
    expect(estimateCostUsd('claude-fable-5-2', { input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 0 })).toBe(0.2);
    expect(estimateCostUsd('claude-opus-5', { input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 0 })).toBe(0.5);
    expect(estimateCostUsd('gpt-6.2-sol', { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 })).toBe(2 + 10 + 0.1 + 2.5);
    expect(estimateCostUsd('claude-opus-5-5@vertex', { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 })).toBe(4);
    expect(estimateCostUsd('a-model-we-do-not-know', { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })).toBeNull();
  });
});

describe('an account’s usage added up', () => {
  const day = (p: Partial<AiUsageDay>): AiUsageDay => ({
    connectionId: 'a',
    agentId: 'finanzas',
    day: '2026-11-20',
    model: null,
    uses: 1,
    failures: 0,
    tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
    costUsd: 0.01,
    lastAt: '2026-11-20T10:00:00Z',
    ...p,
  });

  it('per day and per agent, only its own rows', () => {
    const s = summarizeUsage(
      [
        day({}),
        day({ day: '2026-11-21', agentId: 'redes', uses: 3, lastAt: '2026-11-21T09:00:00Z' }),
        day({ day: '2026-11-21', uses: 0, failures: 2, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: null, lastAt: '2026-11-21T23:00:00Z' }),
        day({ connectionId: 'b', uses: 99 }),
      ],
      'a',
    );
    expect(s).toMatchObject({ uses: 4, failures: 2, tokens: 30, costUsd: 0.02, lastAt: '2026-11-21T09:00:00Z' });
    expect(s.byDay).toEqual([
      { day: '2026-11-20', uses: 1, tokens: 15 },
      { day: '2026-11-21', uses: 3, tokens: 15 },
    ]);
    expect(s.byAgent[0]).toEqual({ agentId: 'redes', uses: 3, tokens: 15 });
  });

  it('a subscription has no cost', () => {
    expect(summarizeUsage([day({ costUsd: null })], 'a').costUsd).toBeNull();
  });
});

describe('which subscription has the most use to lose (weeklyUseScore)', () => {
  const now = new Date('2026-11-30T12:00:00Z');
  const week = (utilization: number | null, resetsAt: string | null) => ({ sevenDay: { utilization, resetsAt, status: 'allowed' } });

  it('is the share of the week left over the hours until it resets', () => {
    // 60% left, 24 hours to go.
    expect(weeklyUseScore(week(0.4, '2026-12-01T12:00:00Z'), now)).toBeCloseTo(0.6 / 24);
    // Less left but resetting sooner beats more left resetting later.
    expect(weeklyUseScore(week(0.8, '2026-11-30T14:00:00Z'), now)).toBeGreaterThan(weeklyUseScore(week(0.1, '2026-12-05T12:00:00Z'), now));
  });

  it('counts no reading, or one without a reset, as a whole week left with a whole week to go', () => {
    expect(weeklyUseScore(null, now)).toBeCloseTo(1 / 168);
    expect(weeklyUseScore({}, now)).toBeCloseTo(1 / 168);
    expect(weeklyUseScore(week(0.5, null), now)).toBeCloseTo(0.5 / 168);
    expect(weeklyUseScore(week(0.5, 'jueves'), now)).toBeCloseTo(0.5 / 168);
  });

  it('counts an unknown utilization as nothing used', () => {
    expect(weeklyUseScore(week(null, '2026-12-01T12:00:00Z'), now)).toBeCloseTo(1 / 24);
  });

  it('counts a week whose reset has passed as a fresh one, resetting whole weeks after the stored time', () => {
    // Stored reset 2 days ago: a new week, which resets in 5 days.
    expect(weeklyUseScore(week(0.95, '2026-11-28T12:00:00Z'), now)).toBeCloseTo(1 / 120);
    // Stored reset 9 days ago: two weeks on, 5 days from now.
    expect(weeklyUseScore(week(0.95, '2026-11-21T12:00:00Z'), now)).toBeCloseTo(1 / 120);
    // A reset exactly now has passed.
    expect(weeklyUseScore(week(0.95, now.toISOString()), now)).toBeCloseTo(1 / 168);
  });

  it('never divides by nothing: a reset a minute away or less counts as a minute', () => {
    expect(weeklyUseScore(week(0.5, '2026-11-30T12:00:01Z'), now)).toBeCloseTo(0.5 * 60);
    expect(Number.isFinite(weeklyUseScore(week(0, '2026-11-30T12:00:00.001Z'), now))).toBe(true);
  });

  it('is zero for a week used up, and never below zero past it', () => {
    expect(weeklyUseScore(week(1, '2026-12-01T12:00:00Z'), now)).toBe(0);
    expect(weeklyUseScore(week(1.2, '2026-12-01T12:00:00Z'), now)).toBe(0);
  });
});

describe('a window read again later (freshWindow)', () => {
  const now = new Date('2026-11-30T12:00:00Z');
  it('keeps one that has not reset', () => {
    const w = { utilization: 0.7, resetsAt: '2026-11-30T15:00:00Z', status: 'rejected' };
    expect(freshWindow(w, 5 * 3_600_000, now)).toBe(w);
  });
  it('empties one that reset, its next reset whole periods on', () => {
    expect(freshWindow({ utilization: 1, resetsAt: '2026-11-30T01:00:00Z', status: 'rejected' }, 5 * 3_600_000, now)).toEqual({
      utilization: 0,
      resetsAt: '2026-11-30T16:00:00.000Z',
      status: null,
    });
  });
});

describe('how an organisation picks its AI accounts, as stored', () => {
  it('reads anything unknown as the owner’s order', () => {
    expect(aiPickFrom('most_left')).toBe('most_left');
    expect(aiPickFrom('order')).toBe('order');
    expect(aiPickFrom('newest')).toBe('order');
    expect(aiPickFrom(null)).toBe('order');
  });
});

describe('the month’s spending, for Empresa', () => {
  const day = (p: Partial<AiUsageDay>): AiUsageDay => ({
    connectionId: 'key',
    agentId: 'finanzas',
    day: '2026-12-03',
    model: null,
    uses: 1,
    failures: 0,
    tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
    costUsd: 1.5,
    lastAt: '2026-12-03T10:00:00Z',
    ...p,
  });

  it('is the month it is in Madrid, not in UTC', () => {
    expect(madridMonth(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12');
    expect(madridMonth(new Date('2026-11-30T22:30:00Z'))).toBe('2026-11');
  });

  it('shares out only this month’s use, per agent, the most first', () => {
    const u = spendUse(
      [
        day({}),
        day({ day: '2026-12-08', costUsd: 0.25 }),
        day({ agentId: 'redes', costUsd: 4 }),
        day({ agentId: null, costUsd: 0.5 }),
        day({ day: '2026-11-30', agentId: 'redes', costUsd: 100 }),
      ],
      '2026-12',
    );
    expect(u.byAgent).toEqual([
      { agentId: 'redes', value: 4 },
      { agentId: 'finanzas', value: 1.75 },
      { agentId: null, value: 0.5 },
    ]);
    expect(u.byAccount).toEqual([{ connectionId: 'key', value: 6.25, costUsd: 6.25 }]);
  });

  it('values a subscription’s use at its model’s list price beside a key’s, without calling it a cost', () => {
    const tokens = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 };
    const u = spendUse([day({ connectionId: 'sub', model: 'claude-sonnet-5-5', tokens, costUsd: null }), day({ costUsd: 1 })], '2026-12');
    expect(u.byAccount).toEqual([
      { connectionId: 'sub', value: 2, costUsd: null },
      { connectionId: 'key', value: 1, costUsd: 1 },
    ]);
    expect(u.byAgent).toEqual([{ agentId: 'finanzas', value: 3 }]);
    expect(u.unpriced).toBe(0);
  });

  it('counts the uses of a model without a price, instead of leaving them out unsaid', () => {
    const u = spendUse([day({ model: 'new-model', costUsd: null, uses: 3 }), day({ uses: 0, failures: 2, costUsd: null, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } })], '2026-12');
    expect(u).toEqual({ byAgent: [], byAccount: [{ connectionId: 'key', value: 0, costUsd: null }], byModel: [], unpriced: 3 });
  });

  it('is nothing when nothing was used this month', () => {
    expect(spendUse([day({ day: '2026-11-29' })], '2026-12')).toEqual({ byAgent: [], byAccount: [], byModel: [], unpriced: 0 });
  });

  it('adds every month up when it is given none', () => {
    const u = spendUse([day({ day: '2026-11-29', costUsd: 1 }), day({ costUsd: 2 })], null);
    expect(u.byAgent).toEqual([{ agentId: 'finanzas', value: 3 }]);
  });

  it('per model, one through Google Cloud with the same one through a key', () => {
    const u = spendUse([day({ model: 'claude-opus-5-5', costUsd: 1 }), day({ model: 'claude-opus-5-5@20261101', costUsd: 2 }), day({ costUsd: 5 })], '2026-12');
    expect(u.byModel).toEqual([
      { model: null, value: 5 },
      { model: 'claude-opus-5-5', value: 3 },
    ]);
  });
});

describe('a monthly credit on a key', () => {
  // Granted 2026-12-20 at 00:14 Madrid, 2026-12-19 23:14 UTC: it renews the same time every month.
  const RENEWS = '2026-12-19T23:14:00.000Z';

  it('runs from its last renewal to its next, whichever month the stored one is', () => {
    expect(creditPeriod(RENEWS, new Date('2026-12-25T00:00:00Z'))).toEqual({ start: new Date(RENEWS), end: new Date('2027-01-19T23:14:00Z') });
    expect(creditPeriod(RENEWS, new Date('2027-03-01T00:00:00Z'))).toEqual({ start: new Date('2027-02-19T23:14:00Z'), end: new Date('2027-03-19T23:14:00Z') });
    // A renewal stored ahead of now: the month before it.
    expect(creditPeriod('2027-01-19T23:14:00Z', new Date('2026-12-25T00:00:00Z')).start).toEqual(new Date(RENEWS));
    // At the renewal itself a new month starts.
    expect(creditPeriod(RENEWS, new Date('2027-01-19T23:14:00Z')).start).toEqual(new Date('2027-01-19T23:14:00Z'));
  });

  it('keeps a day the month lacks at its last', () => {
    expect(creditPeriod('2027-01-31T10:00:00Z', new Date('2027-02-15T00:00:00Z'))).toEqual({
      start: new Date('2027-01-31T10:00:00Z'),
      end: new Date('2027-02-28T10:00:00Z'),
    });
  });

  it('is behind its pace while it spent less than the share of its month gone by', () => {
    // 2026-12-19 23:14 to 2027-01-19 23:14 is 31 days; 2027-01-04 11:14 is half of it.
    const now = new Date('2027-01-04T11:14:00Z');
    expect(creditPace({ usd: 200, renewsAt: RENEWS, usedUsd: 50 }, now)).toEqual({ used: 0.25, budget: 0.5 });
  });

  it('refuses a renewal that is not a time', () => {
    expect(() => creditPeriod('soon', new Date())).toThrow(/not a time/);
  });
});
