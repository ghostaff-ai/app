// What the app read last is shown at once and refreshed underneath (cache.ts, app-speed.md step 2): kept per
// signed-in person, read once however many screens ask, wiped on sign-out. A chat opens with its last messages
// from the phone, and what the database no longer has goes once it answers.
import type { ChatMessage } from '@ghostaff/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { cacheWritten, clearCache, fetchShared, MAX_STORED, peekCache, readCache, setCacheOwner, useCached, watchCache, writeCache } from '@/lib/cache';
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

const NONE: string[] = [];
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

describe('a read still running when somebody else signs in', () => {
  /** A read of the team asked by Ana, answered when the test says. */
  const asked = () => {
    let answer!: (names: string[]) => void;
    const fetch = jest.fn(() => new Promise<string[]>((r) => (answer = r)));
    return { fetch, answer: (names: string[]) => answer(names) };
  };
  const kept = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('ghostaff.cache.'));

  it.each([
    ['somebody else', () => setCacheOwner('bea')],
    ['nobody', () => setCacheOwner(null)],
  ])('is given to whoever asked and kept nowhere: %s', async (_who, change) => {
    const { fetch, answer } = asked();
    const read = fetchShared('agents:o1', fetch);
    change();
    answer(['de Ana']);
    expect(await read).toEqual(['de Ana']);
    await cacheWritten();
    expect(peekCache('agents:o1')).toBeUndefined();
    expect(await kept()).toEqual([]);
  });

  it('leaves alone what the next person was answered meanwhile', async () => {
    const { fetch, answer } = asked();
    const read = fetchShared('agents:o1', fetch);
    setCacheOwner('bea');
    await fetchShared('agents:o1', async () => ['de Bea']);
    answer(['de Ana']);
    await read;
    expect(peekCache('agents:o1')).toEqual(['de Bea']);
  });

  it('is not shown on a screen still open, which asks again as who is here now', async () => {
    const ana = asked();
    let calls = 0;
    const fetch = () => (++calls === 1 ? ana.fetch() : Promise.resolve(['de Bea']));
    const seen: string[][] = [];
    const { result } = await renderHook(() => {
      const list = useCached<string[]>('agents:o1', fetch, NONE);
      seen.push(list.data);
      return list;
    });
    await act(async () => {
      setCacheOwner('bea');
      ana.answer(['de Ana']);
    });
    await waitFor(() => expect(result.current.data).toEqual(['de Bea']));
    expect(result.current.loading).toBe(false);
    expect(seen).not.toContainEqual(['de Ana']);
  });

  it('that fails says nothing to who is here now', async () => {
    let refuse!: (e: Error) => void;
    let calls = 0;
    const fetch = () => (++calls === 1 ? new Promise<string[]>((_, no) => (refuse = no)) : Promise.resolve(['de Bea']));
    const { result } = await renderHook(() => useCached<string[]>('agents:o1', fetch, NONE));
    await act(async () => {
      setCacheOwner('bea');
      refuse(new Error('de Ana'));
    });
    await waitFor(() => expect(result.current.data).toEqual(['de Bea']));
    expect(result.current.error).toBeNull();
  });
});

describe('an answer that says the same as what is kept', () => {
  const team = () => [{ id: 'a1', name: 'Fin' }];
  const PHONE = 'ghostaff.cache.ana:agents:o1';
  /** The values written to the phone while `work` runs, by key; the index apart. */
  const written = async (work: () => unknown) => {
    await cacheWritten();
    const set = AsyncStorage.setItem as jest.Mock;
    set.mockClear();
    await work();
    await cacheWritten();
    return set.mock.calls.map(([k]) => k as string).filter((k) => k !== 'ghostaff.cache.index');
  };
  const stop: (() => void)[] = [];
  afterEach(() => stop.splice(0).forEach((f) => f()));

  it('keeps the object, tells nobody and writes nothing', async () => {
    const kept = writeCache('agents:o1', team());
    const told = jest.fn();
    stop.push(watchCache('agents:o1', told));
    expect(await written(async () => expect(await fetchShared('agents:o1', async () => team())).toBe(kept))).toEqual([]);
    expect(peekCache('agents:o1')).toBe(kept);
    expect(told).not.toHaveBeenCalled();
  });

  it('a changed one replaces it, is told and written', async () => {
    writeCache('agents:o1', team());
    const told = jest.fn();
    stop.push(watchCache('agents:o1', told));
    const next = [{ id: 'a1', name: 'Finanzas' }];
    expect(await written(() => fetchShared('agents:o1', async () => next))).toEqual([PHONE]);
    expect(peekCache('agents:o1')).toBe(next);
    expect(told).toHaveBeenCalledWith(next);
    expect(await AsyncStorage.getItem(PHONE)).toBe(JSON.stringify(next));
  });

  it("a screen keeps the phone's copy it shows", async () => {
    writeCache('agents:o1', team());
    await cacheWritten();
    setCacheOwner(null);
    setCacheOwner('ana');
    let answer!: (v: unknown) => void;
    const fetch = () => new Promise<unknown>((r) => (answer = r));
    const { result } = await renderHook(() => useCached<unknown>('agents:o1', fetch, null));
    await settle();
    const shown = result.current.data;
    expect(shown).toEqual(team());
    await act(async () => answer(team()));
    expect(result.current).toMatchObject({ loading: false });
    expect(result.current.data).toBe(shown);
  });

  it('stays on the phone however many newer ones come, and what nobody reads goes', async () => {
    writeCache('agents:o1', team());
    writeCache('old', 1);
    for (let n = 0; n < MAX_STORED + 10; n++) {
      writeCache(`messages:t${n}`, n);
      if (n % 50 === 0) writeCache('agents:o1', team());
    }
    await cacheWritten();
    expect(await AsyncStorage.getItem(PHONE)).toBe(JSON.stringify(team()));
    expect(await AsyncStorage.getItem('ghostaff.cache.ana:old')).toBeNull();
    expect(JSON.parse((await AsyncStorage.getItem('ghostaff.cache.index'))!)).toHaveLength(MAX_STORED);
  });

  it('is written after all when the last write failed, or the phone dropped it', async () => {
    await cacheWritten();
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('full'));
    writeCache('agents:o1', team());
    await cacheWritten();
    expect(await AsyncStorage.getItem(PHONE)).toBeNull();
    expect(await written(() => writeCache('agents:o1', team()))).toEqual([PHONE]);
    await AsyncStorage.clear();
    expect(await written(() => writeCache('agents:o1', team()))).toEqual([PHONE]);
  });

  it('one still to be written when the person changes reaches the phone all the same', async () => {
    writeCache('agents:o1', team());
    await cacheWritten();
    const next = [{ id: 'a1', name: 'Finanzas' }];
    writeCache('agents:o1', next);
    setCacheOwner('bea');
    await cacheWritten();
    expect(await AsyncStorage.getItem(PHONE)).toBe(JSON.stringify(next));
  });

  it('signing out leaves nothing on the phone, a write under way included, and what comes after is written', async () => {
    writeCache('agents:o1', team());
    await clearCache();
    await cacheWritten();
    expect((await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('ghostaff.cache.'))).toEqual([]);
    writeCache('agents:o1', team());
    await cacheWritten();
    expect(await AsyncStorage.getItem(PHONE)).toBe(JSON.stringify(team()));
  });

  it('is new again once everything was forgotten', async () => {
    writeCache('agents:o1', team());
    await cacheWritten();
    await clearCache();
    expect(await written(() => writeCache('agents:o1', team()))).toEqual([PHONE]);
    setCacheOwner('bea');
    const hers = team();
    expect(writeCache('agents:o1', hers)).toBe(hers);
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
