// A card's «Ver en el chat» (card-screen.md) opens the chat at the message that asked it. The chat loads only its
// latest messages (listMessages), so a card asked further back loads back to its message, with nothing missing
// between it and the latest.
import type { ChatMessage } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { useThread } from '@/lib/hooks/useChat';

const msg = (id: string, at: string): ChatMessage => ({
  id,
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  state: 'done',
  steps: [],
  authorName: 'Dirección',
  parts: [{ type: 'text', text: id }],
  createdAt: at,
});
const mockLatest = [msg('m3', '2026-12-08T10:00:00Z'), msg('m4', '2026-12-08T11:00:00Z')];
const mockOlder = [msg('m1', '2026-12-01T10:00:00Z'), msg('m2', '2026-12-02T10:00:00Z')];

const mockBack = jest.fn(async (..._a: unknown[]): Promise<ChatMessage[] | null> => mockOlder);

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  getThread: async () => ({ id: 't1', agentId: 'a1' }),
  listMessages: async () => mockLatest,
  listMessagesBackTo: (...a: unknown[]) => mockBack(...a),
  markThreadRead: async () => {},
  myReadMark: async () => null,
  readByAllUntil: async () => null,
  listReactions: async () => [],
  subscribeToReactions: () => () => {},
  subscribeToThread: () => () => {},
}));

const ids = (ms: ChatMessage[]) => ms.map((m) => m.id);

describe('useThread reaching back to a message', () => {
  beforeEach(() => mockBack.mockClear());

  it('loads back to a message older than the latest, up to the oldest loaded', async () => {
    const { result } = await renderHook(() => useThread('t1', 'm1'));
    await act(async () => {});
    expect(mockBack).toHaveBeenCalledWith({}, 't1', 'm1', '2026-12-08T10:00:00Z');
    expect(ids(result.current.messages)).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  it("doesn't read further when the message is among the latest", async () => {
    const { result } = await renderHook(() => useThread('t1', 'm3'));
    await act(async () => {});
    expect(mockBack).not.toHaveBeenCalled();
    expect(ids(result.current.messages)).toEqual(['m3', 'm4']);
  });

  it('keeps the latest when the message is not there to reach', async () => {
    mockBack.mockResolvedValueOnce(null);
    const { result } = await renderHook(() => useThread('t1', 'gone'));
    await act(async () => {});
    expect(ids(result.current.messages)).toEqual(['m3', 'm4']);
  });

  it('says so when loading back fails', async () => {
    mockBack.mockRejectedValueOnce(new Error('sin conexión'));
    const { result } = await renderHook(() => useThread('t1', 'm1'));
    await act(async () => {});
    expect(result.current.error).toBeTruthy();
    expect(ids(result.current.messages)).toEqual(['m3', 'm4']);
  });
});
