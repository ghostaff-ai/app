// A chat opens with its latest messages and loads the ones before as the person scrolls up. An import
// (chat-import.md) writes thousands behind them: the chat reads them once it settles, with no gap.
import type { ChatMessage } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { addMessage, useThread } from '@/lib/hooks/useChat';

const start = Date.parse('2026-12-01T00:00:00Z');
/** The nth message of the chat, a minute after the one before; `importKey` when it was imported. */
const msg = (n: number, importKey?: string): ChatMessage => ({
  id: `m${n}`, threadId: 't1', authorKind: 'person', authorUserId: 'u', authorAgentId: null, state: 'done', steps: [], authorName: 'Ana',
  parts: [{ type: 'text', text: String(n) }], createdAt: new Date(start + n * 60_000).toISOString(), importKey: importKey ?? null,
});
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => msg(from + i));

let mockAll: ChatMessage[] = [];
let mockArrives: (m: ChatMessage) => void = () => {};
const mockList = jest.fn(async (_c: unknown, _t: string, limit = 300, before: string | null = null) => mockAll.filter((m) => !before || m.createdAt <= before).slice(-limit));

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  getThread: async () => ({ id: 't1', agentId: null }),
  listMessages: (...a: Parameters<typeof mockList>) => mockList(...a),
  listMessagesBackTo: async (_c: unknown, _t: string, id: string) => mockAll.slice(mockAll.findIndex((m) => m.id === id)),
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
  afterEach(() => jest.useRealTimers());

  it('loads the page before the oldest, until there is none', async () => {
    mockAll = range(0, 450);
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(ids(result.current.messages)).toEqual(ids(range(150, 450)));
    await act(async () => {
      result.current.loadOlder!();
      result.current.loadOlder!(); // once while it loads
    });
    expect(ids(result.current.messages)).toEqual(ids(range(0, 450)));
    expect(mockList.mock.calls.filter((c) => c[3])).toHaveLength(1);
    expect(result.current.loadOlder).toBeUndefined();
  });

  it('loads one written at the same instant as the oldest, when the page ended between the two', async () => {
    mockAll = [{ ...msg(1), id: 'twin' }, ...range(1, 301)];
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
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
