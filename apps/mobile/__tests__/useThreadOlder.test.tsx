// A chat opens with its latest messages and loads the ones before as the person scrolls up. An import
// (chat-import.md) writes thousands behind them: the chat reads them once it settles, with no gap.
import type { ChatMessage } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { clearCache, setCacheOwner, writeCache } from '@/lib/cache';
import { addMessage, useDraftChat, useThread } from '@/lib/hooks/useChat';

const start = Date.parse('2026-12-01T00:00:00Z');
/** The nth message of the chat, a minute after the one before; `importKey` when it was imported. */
const msg = (n: number, importKey?: string): ChatMessage => ({
  id: `m${n}`, threadId: 't1', authorKind: 'person', authorUserId: 'u', authorAgentId: null, state: 'done', steps: [], authorName: 'Ana',
  parts: [{ type: 'text', text: String(n) }], createdAt: new Date(start + n * 60_000).toISOString(), importKey: importKey ?? null,
});
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => msg(from + i));

let mockAll: ChatMessage[] = [];
let mockPinned: string | null = null;
let mockArrives: (m: ChatMessage) => void = () => {};
const mockList = jest.fn(async (_c: unknown, _t: string, limit = 300, before: string | null = null) => mockAll.filter((m) => !before || m.createdAt <= before).slice(-limit));

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  getThread: async () => ({ id: 't1', agentId: null, pinnedMessage: mockPinned }),
  getMessage: async (_c: unknown, _t: string, id: string) => mockAll.find((m) => m.id === id) ?? null,
  listMessages: (...a: Parameters<typeof mockList>) => mockList(...a),
  listMessagesBackTo: async (_c: unknown, _t: string, id: string, before: string | null) => mockAll.slice(mockAll.findIndex((m) => m.id === id)).filter((m) => !before || m.createdAt <= before),
  markThreadRead: async () => {},
  myReadMark: async () => null,
  readByAllUntil: async () => null,
  listReactions: async () => [],
  subscribeToReactions: () => () => {},
  subscribeToThread: (_c: unknown, _t: string, onMessage: (m: ChatMessage) => void) => {
    mockArrives = onMessage;
    return () => {};
  },
}));

const ids = (ms: ChatMessage[]) => ms.map((m) => m.id);
const settle = () => act(async () => {});

describe('useThread and a long history', () => {
  beforeEach(() => mockList.mockClear());
  afterEach(() => {
    jest.useRealTimers();
    mockPinned = null;
  });

  it('loads the page before the oldest, until there is none', async () => {
    mockAll = range(0, 450);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(ids(result.current.messages)).toEqual(ids(range(410, 450)));
    await act(async () => result.current.loadOlder!());
    expect(ids(result.current.messages)).toEqual(ids(range(150, 450)));
    await act(async () => {
      result.current.loadOlder!();
      result.current.loadOlder!(); // once while it loads
    });
    expect(ids(result.current.messages)).toEqual(ids(range(0, 450)));
    expect(mockList.mock.calls.filter((c) => c[3])).toHaveLength(1);
    expect(result.current.loadOlder).toBeUndefined();
  });

  it('has the first page read, and shows all of it only when asked for', async () => {
    mockAll = range(0, 200);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(result.current.messages).toHaveLength(40);
    mockList.mockClear();
    await act(async () => result.current.loadOlder!());
    expect(ids(result.current.messages)).toEqual(ids(range(0, 200)));
    expect(mockList).not.toHaveBeenCalled();
    expect(result.current.loadOlder).toBeUndefined();
  });

  it('keeps out of the list a change to one that waits, and shows it with it', async () => {
    mockAll = range(0, 200);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    const edited = { ...msg(100), editedAt: '2026-12-02T00:00:00Z' };
    await act(async () => mockArrives(edited));
    expect(ids(result.current.messages)).toEqual(ids(range(160, 200)));
    await act(async () => result.current.loadOlder!());
    expect(result.current.messages[100]).toEqual(edited);
  });

  it('keeps out a change to one further back than all it has read, which would leave a gap', async () => {
    mockAll = range(0, 700);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    await act(async () => mockArrives({ ...msg(100), editedAt: '2026-12-02T00:00:00Z' }));
    await act(async () => result.current.loadOlder!());
    // The page read as it opened still waits, and the change comes with the page before it.
    expect(ids(result.current.messages)).toEqual(ids(range(400, 700)));
    mockAll = mockAll.map((m) => (m.id === 'm101' ? { ...m, editedAt: '2026-12-02T00:00:00Z' } : m));
    await act(async () => result.current.loadOlder!());
    expect(ids(result.current.messages)).toEqual(ids(range(101, 700)));
    expect(result.current.messages[0]!.editedAt).toBeTruthy();
  });

  it('keeps a change that comes while the page it belongs to is being read', async () => {
    mockAll = range(0, 700);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    await act(async () => result.current.loadOlder!());
    let answer!: (ms: ChatMessage[]) => void;
    mockList.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    await act(async () => result.current.loadOlder!());
    const edited = { ...msg(200), editedAt: '2026-12-02T00:00:00Z' };
    await act(async () => mockArrives(edited));
    await act(async () => answer(range(101, 401)));
    expect(ids(result.current.messages)).toEqual(ids(range(101, 700)));
    expect(result.current.messages.find((m) => m.id === 'm200')).toEqual(edited);
  });

  describe('before the database has answered', () => {
    beforeEach(() => setCacheOwner('me'));
    afterEach(async () => {
      await clearCache();
      setCacheOwner(null);
    });
    /** Opened with what the phone kept; `answer` is the database's first one. */
    const open = async (from: number, to: number) => {
      mockAll = range(0, 700);
      writeCache('messages:t1', range(from, to));
      let answer!: (ms: ChatMessage[]) => void;
      mockList.mockImplementationOnce(() => new Promise((r) => (answer = r)));
      const hook = await renderHook(() => useThread('t1'));
      await settle();
      return { ...hook, answer: () => act(async () => answer(range(400, 700))) };
    };

    it('stays at the message gone to meanwhile, with no gap after it', async () => {
      const { result, answer } = await open(640, 680);
      await act(async () => expect(await result.current.reach('m600')).toBe(true));
      await answer();
      expect(ids(result.current.messages)).toEqual(ids(range(571, 700)));
    });

    it('and at one further back than the page it reads', async () => {
      const { result, answer } = await open(640, 680);
      await act(async () => expect(await result.current.reach('m300')).toBe(true));
      await answer();
      expect(ids(result.current.messages)).toEqual(ids(range(271, 700)));
      expect(result.current.loadOlder).toBeDefined();
    });

    it('leaves no change to an old message alone before the latest', async () => {
      const { result, answer } = await open(660, 700);
      await act(async () => mockArrives({ ...msg(100), editedAt: '2026-12-02T00:00:00Z' }));
      await answer();
      expect(ids(result.current.messages)).toEqual(ids(range(660, 700)));
    });
  });

  it('shows from a reply still being written, however far back, for it to be stopped', async () => {
    mockAll = range(0, 200).map((m) => (m.id === 'm120' ? { ...m, authorKind: 'agent', authorAgentId: 'a', state: 'working' } : m));
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(ids(result.current.messages)).toEqual(ids(range(120, 200)));
    expect(result.current.stop).toBeDefined();
  });

  it('keeps the pinned message as it is now while it waits', async () => {
    mockAll = range(0, 200);
    mockPinned = 'm100';
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(result.current.pinnedOlder?.id).toBe('m100');
    const edited = { ...msg(100), editedAt: '2026-12-02T00:00:00Z' };
    await act(async () => mockArrives(edited));
    expect(result.current.pinnedOlder).toEqual(edited);
  });

  it('goes to one that waits without reading, and with no gap', async () => {
    mockAll = range(0, 700);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    mockList.mockClear();
    await act(async () => expect(await result.current.reach('m450')).toBe(true));
    expect(ids(result.current.messages)).toEqual(ids(range(400, 700)));
    expect(mockList).not.toHaveBeenCalled();
  });

  it('loads one written at the same instant as the oldest, when the page ended between the two', async () => {
    mockAll = [{ ...msg(1), id: 'twin' }, ...range(1, 301)];
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(ids(result.current.messages)).not.toContain('twin');
    await act(async () => result.current.loadOlder!());
    expect(ids(result.current.messages)).not.toContain('twin');
    await act(async () => result.current.loadOlder!());
    expect(result.current.messages).toHaveLength(301);
    expect(ids(result.current.messages)).toContain('twin');
  });

  it('keeps the order of one second, as the database writes its instants', () => {
    const at = (id: string, createdAt: string) => ({ ...msg(0), id, createdAt });
    const list = [at('b', '2026-03-01T10:00:00.001+00:00'), at('c', '2026-03-01T10:00:00.002+00:00'), at('a', '2026-03-01T10:00:00+00:00')].reduce(addMessage, [] as ChatMessage[]);
    expect(ids(list)).toEqual(['a', 'b', 'c']);
  });

  it("lets a draft's conversation go back to its first message too", async () => {
    mockAll = range(0, 60);
    const { result } = await renderHook(() => useDraftChat('t1'));
    await settle();
    expect(result.current.messages).toHaveLength(40);
    await act(async () => result.current.loadOlder!());
    expect(result.current.messages).toHaveLength(60);
  });

  it('has nothing older in a short chat', async () => {
    mockAll = range(0, 5);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(result.current.loadOlder).toBeUndefined();
  });

  it('reads an import once it settles, with no gap between what it had and what came', async () => {
    jest.useFakeTimers();
    mockAll = [msg(0), msg(5000)];
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    mockList.mockClear();
    const brought = Array.from({ length: 1000 }, (_, i) => msg(i + 1, `telegram:user1:${i}`));
    mockAll = [msg(0), ...brought, msg(5000)];
    await act(async () => brought.forEach((m) => mockArrives(m)));
    expect(ids(result.current.messages)).toEqual(['m0', 'm5000']);
    await act(async () => void jest.advanceTimersByTime(2_000));
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(ids(result.current.messages)).toEqual([...ids(brought.slice(-299)), 'm5000']);
    expect(result.current.loadOlder).toBeDefined();
  });

  it('leaves a full chat as it is when the import is older than it, and offers to load it', async () => {
    mockAll = range(1000, 1300);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    await act(async () => result.current.loadOlder?.());
    mockList.mockClear();
    await act(async () => mockArrives(msg(1, 'telegram:user1:1')));
    expect(result.current.messages).toHaveLength(300);
    expect(result.current.loadOlder).toBeDefined();
    expect(mockList).not.toHaveBeenCalled();
  });

  it('reads an import that lands among what it shows of a longer chat, and no further back', async () => {
    jest.useFakeTimers();
    mockAll = range(1000, 1100);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    mockList.mockClear();
    const among = { ...msg(1080, 'telegram:user1:1'), id: 'among' };
    mockAll = [msg(1, 'telegram:user1:2'), ...range(1000, 1081), among, ...range(1081, 1100)];
    await act(async () => mockArrives(among));
    await act(async () => void jest.advanceTimersByTime(2_000));
    expect(ids(result.current.messages)).toEqual([...ids(range(1060, 1081)), 'among', ...ids(range(1081, 1100))]);
    expect(result.current.loadOlder).toBeDefined();
    // One older than all it shows waits behind, as the rest of them.
    await act(async () => mockArrives(msg(1, 'telegram:user1:2')));
    await act(async () => void jest.advanceTimersByTime(2_000));
    expect(ids(result.current.messages)).not.toContain('m1');
    expect(mockList).not.toHaveBeenCalled();
  });

  it('takes the transcript an import’s second reading brings for a note it shows as pending', async () => {
    jest.useFakeTimers();
    const voice = (transcription: 'pending' | 'done'): ChatMessage => ({ ...msg(1, 'telegram:user1:1'), parts: [{ type: 'voice', path: 'p', mediaType: 'audio/mp4', durationMs: 1, transcription }] });
    mockAll = [msg(0), voice('pending')];
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    mockAll = [msg(0), voice('done'), msg(2, 'telegram:user1:2')];
    await act(async () => mockArrives(msg(2, 'telegram:user1:2')));
    await act(async () => void jest.advanceTimersByTime(2_000));
    expect(result.current.messages[1]!.parts[0]).toMatchObject({ transcription: 'done' });
  });

  it('takes a later version of an imported message it shows, its transcript', async () => {
    const voice = (transcription: 'pending' | 'done'): ChatMessage => ({ ...msg(1, 'telegram:user1:1'), parts: [{ type: 'voice', path: 'p', mediaType: 'audio/mp4', durationMs: 1, transcription }] });
    mockAll = [voice('pending')];
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    await act(async () => mockArrives(voice('done')));
    expect(result.current.messages[0]!.parts[0]).toMatchObject({ transcription: 'done' });
  });
});
