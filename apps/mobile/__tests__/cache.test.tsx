// What the app read last is shown at once and refreshed underneath (cache.ts, app-speed.md step 2): kept per
// signed-in person, read once however many screens ask, wiped on sign-out. A chat opens with its last messages
// from the phone, and what the database no longer has goes once it answers.
import type { ChatMessage } from '@ghostaff/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { cacheWritten, clearCache, fetchShared, peekCache, readCache, setCacheOwner, useCached, writeCache } from '@/lib/cache';
import { useThread } from '@/lib/hooks/useChat';

let mockListMessages: () => Promise<ChatMessage[]> = async () => [];
let mockGetThread: () => Promise<unknown> = async () => ({ id: 't1', kind: 'agent', agentId: 'a1', title: 'Fin', orgId: 'o1', pinnedMessage: null });
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getThread: () => mockGetThread(),
    listMessages: () => mockListMessages(),
    markThreadRead: async () => {},
    myReadMark: async () => null,
    readByAllUntil: async () => null,
    listReactions: async () => [],
    subscribeToReactions: () => () => {},
    subscribeToThread: () => () => {},
  }),
);

const message = (id: string, text: string, at: string): ChatMessage => ({
  id,
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  authorName: 'Fin',
  state: 'done',
  steps: [],
  parts: [{ type: 'text', text }],
  createdAt: at,
});

const settle = () => act(async () => {});

beforeEach(async () => {
  setCacheOwner(null);
  await AsyncStorage.clear();
  setCacheOwner('ana');
});

describe('useCached', () => {
  it('shows what was read last at once, then what the database says now', async () => {
    writeCache('agents:o1', ['Fin']);
    let answer!: (v: string[]) => void;
    const fetch = () => new Promise<string[]>((r) => (answer = r));
    const { result } = await renderHook(() => useCached<string[]>('agents:o1', fetch, []));
    expect(result.current).toMatchObject({ data: ['Fin'], loading: true });
    await act(async () => answer(['Fin', 'Ventas']));
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual(['Fin', 'Ventas']);
  });

  it('loads from the phone on the next launch, before the database answers', async () => {
    writeCache('agents:o1', ['Fin']);
    await cacheWritten();
    setCacheOwner(null);
    setCacheOwner('ana');
    expect(peekCache('agents:o1')).toBeUndefined();
    const never = () => new Promise<string[]>(() => {});
    const { result } = await renderHook(() => useCached<string[]>('agents:o1', never, []));
    await settle();
    expect(result.current.data).toEqual(['Fin']);
  });

  it("never lets the phone's copy replace a fresher answer", async () => {
    writeCache('agents:o1', ['viejo']);
    await cacheWritten();
    setCacheOwner(null);
    setCacheOwner('ana');
    const fetch = async () => ['nuevo'];
    const { result } = await renderHook(() => useCached<string[]>('agents:o1', fetch, []));
    await settle();
    expect(result.current.data).toEqual(['nuevo']);
  });

  it('reads once however many screens ask at the same time', async () => {
    const fetch = jest.fn(async () => ['Fin']);
    await Promise.all([fetchShared('agents:o1', fetch), fetchShared('agents:o1', fetch)]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps each person's apart", async () => {
    writeCache('agents:o1', ['de Ana']);
    await cacheWritten();
    setCacheOwner('bea');
    expect(await readCache('agents:o1')).toBeUndefined();
  });

  it('forgets everything on sign-out, on the phone too', async () => {
    writeCache('agents:o1', ['Fin']);
    await cacheWritten();
    await clearCache();
    expect(peekCache('agents:o1')).toBeUndefined();
    expect((await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('ghostaff.cache.'))).toEqual([]);
  });

  it('keeps nothing while nobody is signed in', async () => {
    setCacheOwner(null);
    writeCache('agents:o1', ['Fin']);
    await cacheWritten();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });
});

describe('a chat opens from the phone', () => {
  it('with its last messages before the database answers, and keeps the latest once it has', async () => {
    jest.useFakeTimers();
    writeCache('messages:t1', [message('m1', 'guardado', '2026-12-18T10:00:00Z')]);
    let answer!: (ms: ChatMessage[]) => void;
    mockListMessages = () => new Promise((r) => (answer = r));
    const { result } = await renderHook(() => useThread('t1'));
    expect(result.current.messages.map((m) => m.id)).toEqual(['m1']);

    await act(async () => answer([message('m1', 'guardado', '2026-12-18T10:00:00Z'), message('m2', 'nuevo', '2026-12-18T10:01:00Z')]));
    expect(result.current.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    await act(async () => jest.advanceTimersByTime(1_500));
    expect((peekCache<ChatMessage[]>('messages:t1') ?? []).map((m) => m.id)).toEqual(['m1', 'm2']);
    jest.useRealTimers();
  });

  it('drops what the phone kept that the database no longer has', async () => {
    writeCache('messages:t1', [message('gone', 'de otro día', '2026-12-18T09:00:00Z')]);
    mockListMessages = async () => [message('m2', 'nuevo', '2026-12-18T10:01:00Z')];
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(result.current.messages.map((m) => m.id)).toEqual(['m2']);
  });
});
