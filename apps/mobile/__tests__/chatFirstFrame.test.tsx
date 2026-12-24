// A chat's kept messages are there in its first frame, and its messages are asked for without waiting for the agent's
// row (app-speed.md): what is in memory is drawn at once, never another chat's, and what the network says rules.
import type { ChatMessage, ChatThread } from '@ghostaff/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { useLayoutEffect } from 'react';
import { cacheWritten, clearCache, peekCache, setCacheOwner, writeCache } from '@/lib/cache';
import { useAgentChat, useThread } from '@/lib/hooks/useChat';
import { useTeam } from '@/lib/hooks/useTeam';

const mockListMessages = jest.fn();
const mockListThreads = jest.fn();
const mockSubscribe = jest.fn();
let mockOnMessage: (m: ChatMessage) => void = () => {};
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null, useConnections: () => ({ items: [], loaded: false, error: null, reload: mockReload }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: mockNone, reload: mockReload }) }));
jest.mock('@/lib/hooks/useDecisions', () => ({ useInbox: () => ({ decisions: [], reload: mockReload }) }));
jest.mock('@/lib/hooks/useFirstHello', () => ({ useFirstHello: () => {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: mockOrg }) }));
const mockReload = async () => {};
const mockNone: never[] = [];
const mockOrg = { id: 'o', role: 'owner' };
let mockBlur: void | (() => void);
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void | (() => void)) =>
    require('react').useEffect(() => {
      mockBlur = effect();
      return () => mockBlur?.();
    }, [effect]),
}));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getThread: async (_c: unknown, id: string) => ({ id, kind: 'agent', agentId: 'a', title: '', orgId: 'o', pinnedMessage: null }),
    listMessages: (_c: unknown, id: string) => mockListMessages(id),
    listThreads: (_c: unknown, _o: string, agentId?: string) => mockListThreads(agentId),
    listMembers: async () => [],
    markThreadRead: async () => {},
    myReadMark: async () => null,
    readByAllUntil: async () => null,
    listReactions: async () => [],
    subscribeToReactions: () => () => {},
    subscribeToThread: (_c: unknown, id: string, onMessage: (m: ChatMessage) => void) => {
      mockSubscribe(id);
      mockOnMessage = onMessage;
      return () => {};
    },
  }),
);

const message = (threadId: string, n = 1): ChatMessage =>
  ({ id: `${threadId}-m${n}`, threadId, authorKind: 'agent', authorUserId: null, authorAgentId: 'a', authorName: 'Fin', state: 'done', steps: [], parts: [{ type: 'text', text: 'hola' }], createdAt: `2026-12-18T10:00:0${n}Z` }) as ChatMessage;
const row = (id: string, agentId: string | null): ChatThread => ({ id, agentId, kind: agentId ? 'agent' : 'general' }) as ChatThread;
const head = (id: string) => ({ id, orgId: 'o', kind: 'agent', agentId: 'a', title: '', pinnedMessage: null });
const keepChat = (id: string) => {
  writeCache(`messages:${id}`, [message(id)]);
  writeCache(`head:${id}`, head(id));
};
const ids = (ms: ChatMessage[] | undefined) => ms?.map((m) => m.id);
const never = () => new Promise<never>(() => {});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
/** The next launch: what was kept is only on the phone. */
const relaunch = async () => {
  await cacheWritten();
  setCacheOwner(null);
  setCacheOwner('me');
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockListMessages.mockImplementation(never);
  mockListThreads.mockImplementation(never);
  setCacheOwner(null);
  await AsyncStorage.clear();
  setCacheOwner('me');
});
afterEach(() => jest.useRealTimers());

/** Renders the agent's chat, noting what each frame had: what was put on screen. */
const openChat = async (first = 'a') => {
  const frames: { messages: string[]; loading: boolean; chatId: string | null }[] = [];
  const hook = await renderHook(
    ({ agent }: { agent: string }) => {
      const chat = useAgentChat('o', agent);
      useLayoutEffect(() => void frames.push({ messages: chat.messages.map((m) => m.id), loading: chat.loading, chatId: chat.chatId }));
      return chat;
    },
    { initialProps: { agent: first } },
  );
  return { ...hook, frames };
};

describe('the first frame', () => {
  it('has the kept messages, and never the shapes', async () => {
    writeCache('threads:o:a', [row('t', 'a')]);
    keepChat('t');
    const { frames } = await openChat();
    await settle();
    expect(frames[0]).toEqual({ messages: ['t-m1'], loading: false, chatId: 't' });
    expect(frames.some((r) => r.loading)).toBe(false);
  });

  it("of the next chat never has the one before's", async () => {
    writeCache('threads:o:', [row('t', 'a'), row('u', 'b')]);
    writeCache('threads:o:a', [row('t', 'a')]);
    keepChat('t');
    keepChat('u');
    const { frames, rerender } = await openChat();
    for (const [agent, shown] of [['b', ['u-m1']], ['c', []]] as const) {
      frames.length = 0;
      await rerender({ agent });
      await settle();
      expect(frames.map((r) => r.messages).filter((ms) => ms.join() !== shown.join())).toEqual([]);
    }
  });

  it('has them too on coming back from a chat whose row never came', async () => {
    writeCache('threads:o:', [row('t', 'a'), row('u', 'b')]);
    keepChat('t');
    mockListThreads.mockImplementation((agent) => (agent === 'a' ? Promise.resolve([row('t', 'a')]) : never()));
    const { frames, rerender } = await openChat();
    await settle();
    await rerender({ agent: 'b' });
    await settle();
    frames.length = 0;
    await rerender({ agent: 'a' });
    await settle();
    expect(frames.filter((r) => r.messages.join() !== 't-m1')).toEqual([]);
  });

  it("of the next chat never has the one before's error", async () => {
    mockListMessages.mockImplementation((id) => (id === 't' ? Promise.reject(new Error('roto')) : never()));
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useThread(id), { initialProps: { id: 't' } });
    await settle();
    expect(result.current.error).not.toBeNull();
    await rerender({ id: 'u' });
    expect(result.current.error).toBeNull();
  });
});

describe("the agent's chat before its row is read", () => {
  it("asks for its messages at once, by the organisation's list, and only once when the row says the same", async () => {
    writeCache('threads:o:', [row('g', null), row('t', 'a')]);
    let answer!: (ts: ChatThread[]) => void;
    mockListThreads.mockReturnValue(new Promise((r) => (answer = r)));
    const { result } = await openChat();
    expect(mockListMessages.mock.calls).toEqual([['t']]);
    await act(async () => answer([row('t', 'a')]));
    expect(result.current.chatId).toBe('t');
    expect(mockListMessages).toHaveBeenCalledTimes(1);
    expect(mockSubscribe.mock.calls).toEqual([['t']]);
  });

  it("finds that list on the phone when the app starts at the chat", async () => {
    writeCache('threads:o:', [row('t', 'a')]);
    keepChat('t');
    await relaunch();
    const { result, frames } = await openChat();
    await settle();
    expect(ids(result.current.messages)).toEqual(['t-m1']);
    expect(frames.some((r) => !r.loading && !r.messages.length)).toBe(false);
  });

  it('drops it when the row says there is none, and stays without it as the row is read again', async () => {
    writeCache('threads:o:', [row('t', 'a')]);
    keepChat('t');
    mockListThreads.mockResolvedValueOnce([]);
    const { result } = await openChat();
    await settle();
    expect(result.current).toMatchObject({ chatId: null, messages: [], loading: false });
    await act(async () => void result.current.reload());
    expect(result.current.chatId).toBeNull();
  });

  it("keeps it when the row can't be read", async () => {
    writeCache('threads:o:', [row('t', 'a')]);
    mockListThreads.mockRejectedValue(new Error('offline'));
    const { result } = await openChat();
    await settle();
    expect(result.current.chatId).toBe('t');
  });

  it("waits, not the welcome, when only the organisation's list lacks it", async () => {
    writeCache('threads:o:', [row('u', 'b')]);
    const { result } = await openChat();
    await settle();
    expect(result.current).toMatchObject({ chatId: null, loading: true });
  });

  it('is the welcome at once when it was known that nobody had written', async () => {
    writeCache('threads:o:', [row('u', 'b')]);
    writeCache('threads:o:a', []);
    const { frames } = await openChat();
    expect(frames[0]).toEqual({ messages: [], loading: false, chatId: null });
  });
});

describe('a chat left at once', () => {
  const leave = async (how: (hook: { unmount: () => Promise<void> | void; rerender: (p: { id: string }) => Promise<void> | void }) => Promise<void> | void) => {
    mockListMessages.mockImplementation(async (id: string) => (id === 't' ? [message('t')] : never()));
    const hook = await renderHook(({ id }: { id: string }) => useThread(id), { initialProps: { id: 't' } });
    await settle();
    await act(async () => mockOnMessage(message('t', 2)));
    await act(async () => how(hook));
  };

  it.each([
    ['closed', (h: { unmount: () => unknown }) => h.unmount()],
    ['changed for another', (h: { rerender: (p: { id: string }) => unknown }) => h.rerender({ id: 'u' })],
  ])('is kept as it was when %s', async (_how, go) => {
    await leave(go as never);
    expect(ids(peekCache('messages:t'))).toEqual(['t-m1', 't-m2']);
  });

  it('is not kept for whoever signs in next, nor after signing out', async () => {
    await leave(async (h) => {
      setCacheOwner('bea');
      await h.unmount();
    });
    expect(peekCache('messages:t')).toBeUndefined();
    setCacheOwner('me');
    await leave(async (h) => {
      await clearCache();
      await h.unmount();
    });
    expect(peekCache('messages:t')).toBeUndefined();
  });
});

describe('Equipo makes the latest chats ready to open', () => {
  const agents = Array.from({ length: 9 }, (_, n) => `a${n}`);
  const keepAll = async () => {
    writeCache('threads:o:', agents.map((a) => row(`t-${a}`, a)));
    writeCache('levels:o', { a0: 'talk' });
    agents.forEach((a) => {
      writeCache(`threads:o:${a}`, [row(`t-${a}`, a)]);
      keepChat(`t-${a}`);
    });
    await relaunch();
  };

  it('from the phone, the first eight, a second after it settles', async () => {
    await keepAll();
    jest.useFakeTimers();
    await renderHook(() => useTeam());
    await act(async () => void (await jest.advanceTimersByTimeAsync(900)));
    expect(peekCache('messages:t-a0')).toBeUndefined();
    await act(async () => void (await jest.advanceTimersByTimeAsync(200)));
    expect(ids(peekCache('messages:t-a7'))).toEqual(['t-a7-m1']);
    expect(peekCache('head:t-a7')).toEqual(head('t-a7'));
    expect(peekCache('threads:o:a7')).toEqual([row('t-a7', 'a7')]);
    expect(peekCache('levels:o')).toEqual({ a0: 'talk' });
    expect(peekCache('messages:t-a8')).toBeUndefined();
    expect(mockListMessages).not.toHaveBeenCalled();
  });

  it('not once it is left', async () => {
    await keepAll();
    jest.useFakeTimers();
    await renderHook(() => useTeam());
    await act(async () => void (await jest.advanceTimersByTimeAsync(500)));
    await act(async () => mockBlur?.());
    await act(async () => void (await jest.advanceTimersByTimeAsync(2_000)));
    expect(peekCache('messages:t-a0')).toBeUndefined();
  });
});
