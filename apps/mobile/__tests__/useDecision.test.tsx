import AsyncStorage from '@react-native-async-storage/async-storage';
import { type Decision, RULE_KIND } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { cacheWritten, clearCache, peekCache, setCacheOwner, writeCache } from '@/lib/cache';
import { inboxChanged, useDecision } from '@/lib/hooks/useDecisions';

// One decision on screen twice, as a card in its chat and opened whole: both say the same.

const mockGet = jest.fn();
const mockAnswer = jest.fn();
const mockUnanswer = jest.fn();
jest.mock('@ghostaff/shared/services', () => ({
  getDecision: () => mockGet(),
  answerDecision: () => mockAnswer(),
  unanswerDecision: () => mockUnanswer(),
  decisionAnswered: async () => {},
  okStreak: async () => 0,
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', displayName: 'Ana' } }) }));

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

describe('shown at once as a list last had it', () => {
  const rule = { ...open, kind: RULE_KIND, ruleProposal: 'No abrir los domingos.' } as unknown as Decision;
  beforeEach(() => setCacheOwner('u'));
  afterEach(async () => {
    await clearCache();
    setCacheOwner(null);
  });
  /** The database answering when the test says. */
  const pending = () => {
    let settle!: { resolve: (d: Decision | null) => void; reject: (e: Error) => void };
    mockGet.mockReturnValue(new Promise<Decision | null>((resolve, reject) => (settle = { resolve, reject })));
    return { resolve: (d: Decision | null) => settle.resolve(d), reject: (e: Error) => settle.reject(e) };
  };

  it('shows the kept one before the database answers, then what it says', async () => {
    writeCache('inbox:o', [open]);
    const db = pending();
    const { result } = await renderHook(() => useDecision('d1'));
    expect(result.current).toMatchObject({ decision: open, loading: false });
    expect(mockGet).toHaveBeenCalledTimes(1);
    await act(async () => db.resolve(answered));
    expect(result.current.decision).toEqual(answered);
  });

  it('takes the answered copy over the open one', async () => {
    writeCache('inbox:o', [open]);
    writeCache('decided:o', [answered]);
    pending();
    const { result } = await renderHook(() => useDecision('d1'));
    expect(result.current.decision).toEqual(answered);
  });

  it('opened again after its answer was taken back, is not shown answered', async () => {
    writeCache('decided:o', [answered, { ...answered, id: 'd2' }]);
    writeCache('inbox:o', [open]);
    mockGet.mockResolvedValue(answered);
    mockUnanswer.mockResolvedValue(open);
    const first = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    mockGet.mockResolvedValue(open);
    await act(async () => first.result.current.takeBack());
    await first.unmount();
    pending();
    const { result } = await renderHook(() => useDecision('d1'));
    expect(result.current.decision).toEqual(open);
    expect(peekCache<Decision[]>('decided:o')?.map((d) => d.id)).toEqual(['d2']);
  });

  it('waits for the read for a rule, whose text is signed', async () => {
    writeCache('inbox:o', [rule]);
    const db = pending();
    const { result } = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    expect(result.current).toMatchObject({ decision: null, loading: true });
    await act(async () => db.resolve(rule));
    expect(result.current).toMatchObject({ decision: rule, loading: false });
  });

  it('is not an action or a photo’s proposal kept under that id', async () => {
    writeCache('inbox:o', [{ ...open, action: { id: 'd1' } }, { ...open, proposal: { agentId: 'd1' } }]);
    pending();
    const { result } = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    expect(result.current).toMatchObject({ decision: null, loading: true });
  });

  it('gives way to a database that says it is gone', async () => {
    writeCache('inbox:o', [open]);
    mockGet.mockResolvedValue(null);
    const { result } = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    expect(result.current).toMatchObject({ decision: null, loading: false, error: null });
  });

  it('stays when the read fails', async () => {
    writeCache('inbox:o', [open]);
    mockGet.mockRejectedValue(new Error('sin red'));
    const { result } = await renderHook(() => useDecision('d1'));
    await act(async () => {});
    expect(result.current).toMatchObject({ decision: open, loading: false });
  });

  it('never shows the one before under another id', async () => {
    const other = { ...open, id: 'd2' } as Decision;
    writeCache('inbox:o', [open]);
    pending();
    const seen: (string | null)[] = [];
    const { rerender } = await renderHook(({ id }: { id: string }) => {
      const d = useDecision(id);
      seen.push(`${id}:${d.decision?.id ?? null}:${d.loading}`);
      return d;
    }, { initialProps: { id: 'd1' } });
    const db = pending();
    await rerender({ id: 'd2' });
    expect(seen).not.toContain('d2:d1:false');
    expect(seen.at(-1)).toBe('d2:null:true');
    await act(async () => db.resolve(other));
    expect(seen.at(-1)).toBe('d2:d2:false');
  });

  describe('from the phone, on a fresh launch', () => {
    const fromBefore = async (list: Decision[]) => {
      writeCache('inbox:o', list);
      await cacheWritten();
      setCacheOwner(null);
      setCacheOwner('u');
    };

    it('shows it before the database answers', async () => {
      await fromBefore([open]);
      pending();
      const { result } = await renderHook(() => useDecision('d1'));
      await act(async () => {});
      expect(result.current).toMatchObject({ decision: open, loading: false });
    });

    it('drops it when the database answered first, even that there is none', async () => {
      await fromBefore([open]);
      const storage = jest.mocked(AsyncStorage.getItem).getMockImplementation();
      let phone: (raw: string) => void = () => {};
      jest.mocked(AsyncStorage.getItem).mockImplementation(() => new Promise((r) => (phone = r)));
      mockGet.mockResolvedValue(null);
      const { result } = await renderHook(() => useDecision('d1'));
      await act(async () => {});
      expect(result.current).toMatchObject({ decision: null, loading: false });
      jest.mocked(AsyncStorage.getItem).mockImplementation(async (k) => (k.includes('inbox') ? JSON.stringify([open]) : null));
      await act(async () => phone('[]'));
      jest.mocked(AsyncStorage.getItem).mockImplementation(storage);
      expect(result.current).toMatchObject({ decision: null, loading: false });
    });
  });
});
