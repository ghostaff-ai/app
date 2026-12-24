// Realtime doesn't promise delivery: on 2026-11-29 the team-chat e2e flow missed an agent's
// reply on a healthy channel (no error, no close) eight times out of ~100 runs, and the
// person never saw it until they opened the chat again
// (docs/incidents/2026-11-30-chat-reply-missed.md). After the person writes, the chat reads
// its messages again a few times while it waits for the answer, so a lost event costs
// seconds, not the reply.
import { type ChatMessage, TEXTS } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { connection } from '@/lib/connection';
import { useThread } from '@/lib/hooks/useChat';
import { replyFailed } from '@/lib/replyFailures';

const mine: ChatMessage = {
  id: 'm1',
  threadId: 't1',
  authorKind: 'person',
  authorUserId: 'u1',
  authorAgentId: null,
  state: 'done',
  steps: [],
  authorName: 'Olga',
  parts: [{ type: 'text', text: 'Prepara el turno' }],
  createdAt: '2026-11-30T10:00:00Z',
};
const reply: ChatMessage = { ...mine, id: 'm2', authorKind: 'agent', authorUserId: null, authorAgentId: 'a1', authorName: 'Dirección', parts: [{ type: 'text', text: 'Lo preparo' }], createdAt: '2026-11-30T10:00:01Z' };

let mockStored: ChatMessage[] = [];
const mockList = jest.fn(async (limit = 300) => structuredClone(mockStored.slice(-limit)));
let mockArrives: (m: ChatMessage) => void = () => {};
let mockLive: () => void = () => {};
let mockTrouble: () => void = () => {};

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  getThread: async () => ({ id: 't1', agentId: 'a1' }),
  listMessages: (_c: unknown, _t: string, limit?: number) => mockList(limit),
  markThreadRead: async () => {},
  myReadMark: async () => null,
  readByAllUntil: async () => null,
  listReactions: async () => [],
  subscribeToReactions: () => () => {},
  // Live, and then silent: the reply's event never comes by itself.
  subscribeToThread: (_c: unknown, _t: string, arrives: typeof mockArrives, live: () => void, _head: unknown, trouble: () => void) => {
    mockArrives = arrives;
    mockLive = live;
    mockTrouble = trouble;
    return () => {};
  },
}));

const texts = (ms: ChatMessage[]) => ms.map((m) => (m.parts[0] as { text: string }).text);

describe('useThread after the person writes', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockStored = [];
    mockList.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('shows the reply even when its live event is lost', async () => {
    const { result } = await renderHook(() => useThread('t1'));
    await act(async () => {});
    // Stored: the queue hands it to the chat (sendQueue.ts).
    mockStored = [mine];
    await act(async () => result.current.add(mine));
    // The agent answers; Realtime never tells the app.
    mockStored = [mine, reply];
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_000);
    });
    expect(texts(result.current.messages)).toEqual(['Prepara el turno', 'Lo preparo']);
  });

  it('waits for the reply in a chat the first message opened', async () => {
    const { result, rerender } = await renderHook(({ id }: { id: string | null }) => useThread(id), { initialProps: { id: null as string | null } });
    // useAgentChat: the message opened the thread; the hook learns its id after.
    await act(async () => result.current.expectReply());
    mockStored = [mine];
    await rerender({ id: 't1' });
    await act(async () => {});
    mockStored = [mine, reply];
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_000);
    });
    expect(texts(result.current.messages)).toEqual(['Prepara el turno', 'Lo preparo']);
  });

  it('stops reading again once the wait is over', async () => {
    const { result } = await renderHook(() => useThread('t1'));
    await act(async () => {});
    // Stored: the queue hands it to the chat (sendQueue.ts).
    mockStored = [mine];
    await act(async () => result.current.add(mine));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5 * 60_000);
    });
    const reads = mockList.mock.calls.length;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(mockList.mock.calls.length).toBe(reads);
  });

  it('stops reading again when the thread closes', async () => {
    const { result, unmount } = await renderHook(() => useThread('t1'));
    await act(async () => {});
    // Stored: the queue hands it to the chat (sendQueue.ts).
    mockStored = [mine];
    await act(async () => result.current.add(mine));
    const reads = mockList.mock.calls.length;
    await unmount();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(mockList.mock.calls.length).toBe(reads);
  });
});

it('no longer says there was no connection once it is back, whatever could not be read', async () => {
  jest.useFakeTimers();
  const real = globalThis.fetch;
  const { result } = await renderHook(() => useThread('t1'));
  await act(async () => {});
  // A card's reply that couldn't start, or older messages: not the read that `load` repeats.
  await act(async () => replyFailed('t1', TEXTS.network));
  expect(result.current.error).toBe(TEXTS.network);
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch');
  }) as unknown as typeof fetch;
  await act(async () => {
    connection.doubt();
    await jest.advanceTimersByTimeAsync(5_000);
  });
  await act(async () => connection.reached());
  expect(result.current.error).toBeNull();
  globalThis.fetch = real;
  jest.useRealTimers();
});

it('reads again when the service is back, and no longer says it could not', async () => {
  jest.useFakeTimers();
  const real = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch');
  }) as unknown as typeof fetch;
  mockList.mockImplementationOnce(async () => {
    throw new TypeError('Failed to fetch');
  });
  const { result } = await renderHook(() => useThread('t1'));
  await act(async () => {});
  expect(result.current.error).not.toBeNull();
  await act(async () => {
    connection.doubt();
    await jest.advanceTimersByTimeAsync(5_000);
  });
  mockStored = [mine];
  await act(async () => connection.reached());
  expect(texts(result.current.messages)).toEqual(['Prepara el turno']);
  expect(result.current.error).toBeNull();
  globalThis.fetch = real;
  jest.useRealTimers();
});

describe('how much a chat reads again', () => {
  const nth = (n: number): ChatMessage => ({ ...mine, id: `n${n}`, parts: [{ type: 'text', text: String(n) }], createdAt: new Date(Date.parse(mine.createdAt) + n * 1000).toISOString() });
  const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => nth(from + i));
  const ids = (ms: ChatMessage[]) => ms.map((m) => m.id);
  /** How many messages each read asked for, since last looked. */
  const asked = () => {
    const limits = mockList.mock.calls.map(([limit]) => limit);
    mockList.mockClear();
    return limits;
  };
  const open = async () => {
    const hook = await renderHook(() => useThread('t1'));
    await act(async () => {});
    return hook;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    mockStored = range(0, 100);
    mockList.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('all of it to open, then the newest: when it goes live and while it waits for an answer', async () => {
    const { result } = await open();
    await act(async () => mockLive());
    await act(async () => mockLive());
    expect(asked()).toEqual([300, 40, 40]);
    mockStored = [...mockStored, nth(100)];
    await act(async () => result.current.add(nth(100)));
    await act(async () => void (await jest.advanceTimersByTimeAsync(5 * 60_000)));
    expect(asked()).toEqual([40, 40, 40, 40, 40, 40]);
    expect(ids(result.current.messages)).toEqual(ids(range(0, 101)));
  });

  it('all of it until one read has gone well', async () => {
    mockList.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    const { result } = await open();
    expect(result.current.error).not.toBeNull();
    await act(async () => mockLive());
    expect(result.current.error).toBeNull();
    await act(async () => mockLive());
    expect(asked()).toEqual([300, 300, 40]);
  });

  it('all of it once the connection is back after trouble, and again if that read fails', async () => {
    await open();
    await act(async () => mockLive());
    asked();
    await act(async () => mockTrouble());
    mockList.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    await act(async () => mockLive());
    await act(async () => mockLive());
    await act(async () => mockLive());
    expect(asked()).toEqual([300, 300, 40]);
  });

  it('all of it when the service is back', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await open();
    await act(async () => {
      connection.doubt();
      await jest.advanceTimersByTimeAsync(5_000);
    });
    asked();
    await act(async () => connection.reached());
    expect(asked()).toEqual([300]);
    globalThis.fetch = real;
  });

  it('all of it when the connection dropped again while it was being read', async () => {
    await open();
    await act(async () => mockTrouble());
    let answer!: (ms: ChatMessage[]) => void;
    mockList.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    await act(async () => mockLive());
    asked();
    await act(async () => mockTrouble());
    await act(async () => answer(mockStored));
    await act(async () => mockLive());
    expect(asked()).toEqual([300]);
  });

  it('all of it when only a read asked for before the last drop has come', async () => {
    await open();
    let answer!: (ms: ChatMessage[]) => void;
    mockList.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    await act(async () => mockTrouble());
    await act(async () => mockLive());
    mockList.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    await act(async () => mockTrouble());
    await act(async () => mockLive());
    await act(async () => answer(mockStored));
    asked();
    await act(async () => mockLive());
    expect(asked()).toEqual([300]);
  });

  it('all of it when more was missed than the newest bring, even with the latest on screen', async () => {
    const { result } = await open();
    asked();
    mockStored = range(0, 160);
    await act(async () => mockArrives(nth(159)));
    await act(async () => mockLive());
    expect(asked()).toEqual([40, 300]);
    expect(ids(result.current.messages)).toEqual(ids(range(0, 160)));
  });

  it('only the newest when they reach what is on screen', async () => {
    const { result } = await open();
    asked();
    mockStored = range(0, 139);
    await act(async () => mockLive());
    expect(asked()).toEqual([40]);
    expect(ids(result.current.messages)).toEqual(ids(range(0, 139)));
  });

  it('and the newest say nothing of whether there are older ones, nor that what they lack is gone', async () => {
    mockStored = range(0, 450);
    const { result } = await open();
    expect(result.current.loadOlder).toBeDefined();
    await act(async () => mockLive());
    expect(result.current.loadOlder).toBeDefined();
    expect(ids(result.current.messages)).toEqual(ids(range(150, 450)));
  });
});
