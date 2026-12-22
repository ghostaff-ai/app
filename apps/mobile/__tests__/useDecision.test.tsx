import type { Decision } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { inboxChanged, useDecision } from '@/lib/hooks/useDecisions';

// One decision on screen twice, as a card in its chat and opened whole: both say the same.

const mockGet = jest.fn();
const mockAnswer = jest.fn();
const mockUnanswer = jest.fn();
jest.mock('@ghostaff/shared/services', () => ({
  getDecision: () => mockGet(),
  answerDecision: () => mockAnswer(),
  unanswerDecision: () => mockUnanswer(),
  okStreak: async () => 0,
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { displayName: 'Ana' } }) }));

const open = { id: 'd1', orgId: 'o', proposedBy: 'f', kind: 'k', answer: null } as unknown as Decision;
const answered = { ...open, answer: { kind: 'ok', at: '2026-12-17T10:00:00Z' } } as unknown as Decision;

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(open);
  mockAnswer.mockReset();
});

it('reads it again when a decision is answered on this phone', async () => {
  const { result } = await renderHook(() => useDecision('d1'));
  await act(async () => {});
  expect(result.current.decision).toEqual(open);
  mockGet.mockResolvedValue(answered);
  await act(async () => inboxChanged());
  expect(result.current.decision).toEqual(answered);
});

it('drops a read that lands after a newer one', async () => {
  let late: (d: Decision) => void = () => {};
  mockGet.mockReturnValueOnce(new Promise((r) => (late = r))).mockResolvedValue(answered);
  const { result } = await renderHook(() => useDecision('d1'));
  await act(async () => inboxChanged());
  await act(async () => late(open));
  expect(result.current.decision).toEqual(answered);
});

it('refused, shows what it is now and says why', async () => {
  const { result } = await renderHook(() => useDecision('d1'));
  await act(async () => {});
  mockAnswer.mockRejectedValue(new Error('ya está respondida'));
  mockGet.mockResolvedValue(answered);
  await act(async () => {
    await expect(result.current.answer({ answer: 'ok' })).rejects.toThrow('ya está respondida');
  });
  expect(result.current.decision).toEqual(answered);
});

describe('answered at once (AGENTS.md, «It feels instant»)', () => {
  /** The database answering when the test says. */
  const later = () => {
    let settle!: { resolve: (d: Decision) => void; reject: (e: Error) => void };
    const p = new Promise<Decision>((resolve, reject) => (settle = { resolve, reject }));
    return { p, ...settle! };
  };

  it('shows the answer, with who gave it, before the database has it', async () => {
    const db = later();
    mockAnswer.mockReturnValue(db.p);
    const { result } = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    let sent!: Promise<void>;
    await act(async () => {
      sent = result.current.answer({ option: 'viernes', note: 'mejor por la tarde' });
    });
    expect(result.current.decision?.answer).toMatchObject({ answer: 'ok', option: 'viernes', note: 'mejor por la tarde', byName: 'Ana', source: 'app', writtenBackAt: null });
    mockGet.mockResolvedValue(answered);
    await act(async () => {
      db.resolve(answered);
      await sent;
    });
    expect(result.current.decision).toEqual(answered);
  });

  it('refused, turns back to open at once, then shows what the database says', async () => {
    const db = later();
    mockAnswer.mockReturnValue(db.p);
    let read!: (d: Decision) => void;
    const { result } = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    let sent!: Promise<void>;
    await act(async () => {
      sent = result.current.answer({ answer: 'no' });
    });
    expect(result.current.decision?.answer?.answer).toBe('no');
    mockGet.mockReturnValue(new Promise<Decision>((r) => (read = r)));
    await act(async () => {
      db.reject(new Error('sin red'));
      await expect(sent).rejects.toThrow('sin red');
    });
    expect(result.current.decision).toEqual(open);
    await act(async () => read(answered));
    expect(result.current.decision).toEqual(answered);
  });

  it('takes an answer back at once', async () => {
    mockGet.mockResolvedValue(answered);
    mockUnanswer.mockReturnValue(new Promise(() => {}));
    const { result } = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    await act(async () => {
      void result.current.takeBack();
    });
    expect(result.current.decision?.answer).toBeNull();
  });

  it('a read from before the answer, landing after it, does not undo it', async () => {
    let stale!: (d: Decision) => void;
    const { result } = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    mockGet.mockReturnValue(new Promise<Decision>((r) => (stale = r)));
    await act(async () => inboxChanged());
    mockAnswer.mockReturnValue(new Promise(() => {}));
    await act(async () => {
      void result.current.answer({ answer: 'ok' });
    });
    await act(async () => stale(open));
    expect(result.current.decision?.answer?.answer).toBe('ok');
  });
});
