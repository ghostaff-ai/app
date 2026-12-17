import type { ChatMessage, Decision } from '@ghostaff/shared';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useMessageActions } from '@/lib/hooks/useMessageActions';
import { startOf } from '@/lib/zoom';

// A decision answered in words from the chat's box (decision-in-chat.md, decision 4): the words are its
// answer, never also a message; anything else replied to stays conversation.

const mockOpen = jest.fn<Promise<Decision[]>, [string[]]>();
const mockAnswer = jest.fn(async () => {});
jest.mock('@/lib/hooks/useDecisions', () => ({
  openDecisionsOf: (ids: string[]) => mockOpen(ids),
  answerInWords: (...a: unknown[]) => (mockAnswer as unknown as (...x: unknown[]) => Promise<void>)(...a),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('@/lib/haptics', () => ({ tap: jest.fn(), success: jest.fn(), selection: jest.fn() }));
jest.mock('@/lib/attach', () => ({ pickToAttach: jest.fn(), MAX_FILE_BYTES: 1 }));

const decision = { id: 'd1', orgId: 'o', question: '¿Cuándo publico?', kind: 'cuando', highStakes: false, answer: null, closedAt: null } as unknown as Decision;
const message = (ids: string[]) =>
  ({ id: 'm1', threadId: 't', authorKind: 'agent', authorAgentId: 'a', authorUserId: null, authorName: 'Redes', state: 'done', parts: [{ type: 'text', text: 'Mira' }, ...ids.map((decisionId) => ({ type: 'decision', decisionId, question: '?' }))], createdAt: '2026-12-17T10:00:00Z' }) as unknown as ChatMessage;
const send = jest.fn(async () => {});
const sendVoice = jest.fn(async () => {});
const dictate = jest.fn(async () => 'mejor el jueves');
const none = async () => {};
const actions = { edit: none, remove: none, react: none, pin: none, forward: async () => 'x' };
const hook = () =>
  renderHook(() => useMessageActions({ messages: [], reactions: [], actions, me: 'ana', canWrite: true, pinned: null, agents: [], send, sendVoice, dictate, jumpTo: () => {}, onError: () => {} }));

beforeEach(() => {
  jest.clearAllMocks();
  mockOpen.mockResolvedValue([decision]);
});

it('answers the one open decision of the message replied to, and posts nothing', async () => {
  const { result } = await hook();
  await act(async () => result.current.itemProps(message(['d1'])).onReply!());
  await waitFor(() => expect(result.current.answering).toBe(true));
  expect(result.current.attach).toBeUndefined();
  await act(async () => result.current.send('El jueves, que hay feria'));
  expect(mockAnswer).toHaveBeenCalledWith('d1', 'El jueves, que hay feria');
  expect(send).not.toHaveBeenCalled();
  expect(result.current.answering).toBe(false);
});

it('waits to know whether it answers one before sending', async () => {
  let found: (d: Decision[]) => void = () => {};
  mockOpen.mockReturnValue(new Promise((r) => (found = r)));
  const { result } = await hook();
  await act(async () => result.current.itemProps(message(['d1'])).onReply!());
  let sent: Promise<void>;
  await act(async () => {
    sent = result.current.send('El jueves');
    found([decision]);
    await sent;
  });
  expect(mockAnswer).toHaveBeenCalledWith('d1', 'El jueves');
  expect(send).not.toHaveBeenCalled();
});

it('is an ordinary reply when none waits, several do, or it is high-stakes', async () => {
  for (const open of [[], [decision, { ...decision, id: 'd2' }], [{ ...decision, highStakes: true }]]) {
    mockOpen.mockResolvedValue(open);
    const { result } = await hook();
    await act(async () => result.current.itemProps(message(['d1', 'd2'])).onReply!());
    await act(async () => result.current.send('¿Por qué?'));
    expect(send).toHaveBeenLastCalledWith('¿Por qué?', 'm1');
  }
  expect(mockAnswer).not.toHaveBeenCalled();
});

it('sends nothing when it could not be read', async () => {
  mockOpen.mockRejectedValue(new Error('offline'));
  const { result } = await hook();
  await act(async () => result.current.itemProps(message(['d1'])).onReply!());
  await expect(act(async () => result.current.send('Sí'))).rejects.toThrow('offline');
  expect(send).not.toHaveBeenCalled();
});

it('turns a spoken answer into words in the box, to see before sending', async () => {
  const { result } = await hook();
  await act(async () => result.current.itemProps(message(['d1', 'd2'])).onAnswerInWords!(decision));
  await act(async () => result.current.sendVoice!({} as never, []));
  expect(result.current.prefill?.text).toBe('mejor el jueves');
  expect(sendVoice).not.toHaveBeenCalled();
  expect(mockAnswer).not.toHaveBeenCalled();
});

it('grows from where the card stands', () => {
  expect(startOf({ x: 50, y: 100, width: 200, height: 100 }, { width: 400, height: 800 })).toEqual({ scale: 0.5, dx: -50, dy: -250 });
});
