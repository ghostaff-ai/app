import type { Decision } from '@ghostaff/shared';
import type { EngineAccess } from '@ghostaff/shared/services';
import { act, renderHook } from '@testing-library/react-native';
import { databaseNow, giveAnswer, takeBackLeft, useCanTakeBack } from '@/lib/giveAnswer';

// An answer can be taken back for 30 seconds, on the database's clock, and its agent hears of it at once.

const mockAnswer = jest.fn();
const mockTell = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ answerDecision: () => mockAnswer(), decisionAnswered: (...a: unknown[]) => mockTell(...a) }),
);

const engine = { url: 'http://engine' } as EngineAccess;
const NOW = new Date('2026-12-24T10:00:00Z').getTime();
const answeredAt = (ms: number, over: object = {}) =>
  ({ id: 'd1', closedAt: null, answer: { answer: 'ok', byName: 'Ana', at: new Date(ms).toISOString(), source: 'app', writtenBackAt: null, ...over } }) as unknown as Decision;

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW });
  mockTell.mockReset().mockResolvedValue(undefined);
  // The two clocks agree, whatever the test before left.
  mockAnswer.mockReset().mockResolvedValue(answeredAt(NOW));
  await giveAnswer(null, { decisionId: 'd1', answer: 'ok' });
});
afterEach(() => jest.useRealTimers());

it('tells the engine once the answer is in the database, and never fails with it', async () => {
  mockTell.mockRejectedValue(new Error('sin red'));
  await expect(giveAnswer(engine, { decisionId: 'd1', answer: 'ok' })).resolves.toMatchObject({ id: 'd1' });
  expect(mockTell.mock.calls).toEqual([[engine, 'd1']]);
});

it('tells the engine nothing of an answer the database refused', async () => {
  mockAnswer.mockRejectedValue(new Error('ya está respondida'));
  await expect(giveAnswer(engine, { decisionId: 'd1', answer: 'ok' })).rejects.toThrow('ya está respondida');
  expect(mockTell).not.toHaveBeenCalled();
});

it('stops offering it when the 30 seconds end, with nothing else happening', async () => {
  const d = answeredAt(NOW);
  const { result } = await renderHook(() => useCanTakeBack(d, 'Ana'));
  expect(result.current).toBe(true);
  await act(async () => jest.advanceTimersByTime(29_000));
  expect(result.current).toBe(true);
  await act(async () => jest.advanceTimersByTime(1_100));
  expect(result.current).toBe(false);
});

it('counts on the database’s clock when the phone’s is off', async () => {
  // The phone is five minutes ahead.
  const theirs = NOW - 300_000;
  mockAnswer.mockResolvedValue(answeredAt(theirs));
  const d = await giveAnswer(engine, { decisionId: 'd1', answer: 'ok' });
  expect(databaseNow()).toBe(theirs);
  expect(takeBackLeft(d, 'Ana')).toBe(30_000);
  jest.setSystemTime(NOW + 30_000);
  expect(takeBackLeft(d, 'Ana')).toBe(0);
});

it('is only whoever answered’s, in the app, until the agent has it', () => {
  expect(takeBackLeft(answeredAt(NOW), 'Ana')).toBe(30_000);
  expect(takeBackLeft(answeredAt(NOW), 'Jaime')).toBe(0);
  expect(takeBackLeft(answeredAt(NOW, { source: 'record' }), 'Ana')).toBe(0);
  expect(takeBackLeft(answeredAt(NOW, { writtenBackAt: '2026-12-24T10:00:01Z' }), 'Ana')).toBe(0);
  expect(takeBackLeft({ ...answeredAt(NOW), closedAt: '2026-12-24T10:00:01Z' }, 'Ana')).toBe(0);
  expect(takeBackLeft(null, 'Ana')).toBe(0);
});
