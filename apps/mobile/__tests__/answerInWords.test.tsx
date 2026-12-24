import type { ChatMessage, Decision } from '@ghostaff/shared';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ComponentProps, ReactElement } from 'react';
import type { MessageMenu } from '@/components/chat/MessageMenu';
import { useMessageActions } from '@/lib/hooks/useMessageActions';
import { startOf } from '@/lib/zoom';

// A decision answered in words from the chat's box (decision-in-chat.md, decision 4): the words are its
// answer, never also a message; anything else replied to stays conversation.

const mockOpen = jest.fn<Promise<Decision[]>, [string[]]>();
const mockAnswer = jest.fn(async () => {});
let mockInbox: () => void = () => {};
const mockEngine = { url: 'http://engine' };
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));
jest.mock('@/lib/hooks/useDecisions', () => ({
  onInboxChange: (f: () => void) => {
    mockInbox = f;
    return () => {};
  },
  openDecisionsOf: (ids: string[]) => mockOpen(ids),
  answerInWords: (...a: unknown[]) => (mockAnswer as unknown as (...x: unknown[]) => Promise<void>)(...a),
}));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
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
const actions = { edit: none, remove: none, react: none, pin: none, forward: async () => 'x', report: async () => {} };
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
  expect(mockAnswer).toHaveBeenCalledWith(mockEngine, 'd1', 'El jueves, que hay feria');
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
  expect(mockAnswer).toHaveBeenCalledWith(mockEngine, 'd1', 'El jueves');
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
  await act(async () => {
    await expect(result.current.send('Sí')).rejects.toThrow('offline');
  });
  expect(send).not.toHaveBeenCalled();
  // Back online, the same words go.
  mockOpen.mockResolvedValue([decision]);
  await act(async () => result.current.send('Sí'));
  expect(mockAnswer).toHaveBeenCalledWith(mockEngine, 'd1', 'Sí');
  expect(send).not.toHaveBeenCalled();
});

it('drops words still being transcribed when the box is for something else by then', async () => {
  for (const next of ['closed', 'another'] as const) {
    let heard: (t: string) => void = () => {};
    dictate.mockReturnValueOnce(new Promise((r) => (heard = r)));
    const { result } = await hook();
    await act(async () => result.current.itemProps(message(['d1'])).onAnswerInWords!(decision));
    let spoken: Promise<void>;
    await act(async () => {
      spoken = result.current.sendVoice!({} as never, []);
    });
    await act(async () => {
      if (next === 'another') result.current.itemProps(message(['d2'])).onAnswerInWords!({ ...decision, id: 'd2' });
      else (result.current.above as { props: { onClose: () => void } }).props.onClose();
    });
    await act(async () => {
      heard('mejor el jueves');
      await spoken;
    });
    expect(result.current.prefill).toBeNull();
  }
});

it('is for messages again once its decision is answered with the buttons', async () => {
  const { result } = await hook();
  await act(async () => result.current.itemProps(message(['d1'])).onAnswerInWords!(decision));
  expect(result.current.maxLength).toBe(2000);
  // Another one was answered: this one still waits.
  await act(async () => mockInbox());
  expect(result.current.answering).toBe(true);
  mockOpen.mockResolvedValue([]);
  await act(async () => mockInbox());
  expect(result.current.answering).toBe(false);
  expect(result.current.maxLength).toBeUndefined();
  await act(async () => result.current.send('Gracias'));
  expect(send).toHaveBeenCalledWith('Gracias', null);
  expect(mockAnswer).not.toHaveBeenCalled();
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

it('says in the chat that a report didn’t go only once its menu is closed: open, the menu says it', async () => {
  const onError = jest.fn();
  const report = jest.fn(async () => {
    throw { code: '54000', message: 'too many reports today' };
  });
  const { result } = await renderHook(() =>
    useMessageActions({ messages: [], reactions: [], actions: { ...actions, report }, me: 'ana', canWrite: true, pinned: null, agents: [], send, jumpTo: () => {}, onError }),
  );
  await act(async () => result.current.itemProps(message([])).onMenu!());
  const [menu] = (result.current.overlays as ReactElement<{ children: ReactElement<ComponentProps<typeof MessageMenu>>[] }>).props.children;
  const { onReport, onClose } = menu!.props;
  await act(async () => expect(onReport('m1', 'other')).rejects.toBeTruthy());
  expect(onError).not.toHaveBeenCalled();
  await act(async () => onClose());
  await act(async () => expect(onReport('m1', 'other')).rejects.toBeTruthy());
  expect(onError).toHaveBeenCalledWith('Hoy ya has denunciado muchos mensajes. Prueba mañana.');
});
