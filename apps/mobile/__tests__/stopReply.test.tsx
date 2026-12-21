// Stopping an agent mid-answer (chat-like-whatsapp.md, «Detener la respuesta»): the chat offers the
// stop only while an agent's reply is being written, stops that reply by its id, shows it ended at
// once, and the bubble says quietly that it was stopped.
import type { ChatMessage } from '@ghostaff/shared';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { MessageView } from '@/components/chat/Message';
import { useThread, writingReply } from '@/lib/hooks/useChat';

const mockStop = jest.fn();
let mockMessages: ChatMessage[] = [];

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('expo-audio', () => ({ useAudioPlayer: () => ({}), useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0 }), setAudioModeAsync: jest.fn() }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getThread: async () => ({ id: 't1', agentId: 'a1' }),
    listMessages: async () => mockMessages,
    markThreadRead: async () => {},
    myReadMark: async () => null,
    readByAllUntil: async () => null,
    listReactions: async () => [],
    subscribeToReactions: () => () => {},
    subscribeToThread: () => () => {},
    stopReply: (...a: unknown[]) => mockStop(...a),
  }),
);

const message = (p: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'm1',
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  authorName: 'Finanzas',
  parts: [{ type: 'text', text: 'Este mes vamos' }],
  state: 'done',
  steps: [],
  createdAt: '2026-12-12T10:00:00Z',
  ...p,
});

const settle = () => act(async () => {});

describe('stopping a reply while it is written', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMessages = [];
  });

  it('finds the agent reply being written, and nothing once every reply has ended', () => {
    const asked = message({ id: 'p1', authorKind: 'person', authorUserId: 'ana', authorAgentId: null, state: 'done' });
    expect(writingReply([asked, message({ id: 'r1', state: 'working' })])?.id).toBe('r1');
    expect(writingReply([asked, message({ id: 'r1' })])).toBeNull();
    expect(writingReply([])).toBeNull();
  });

  it('offers to stop only while a reply is written, stops it by its id and shows it ended at once', async () => {
    mockMessages = [message({ id: 'r1', state: 'working' })];
    mockStop.mockResolvedValue(message({ id: 'r1', state: 'done', stoppedAt: '2026-12-12T10:00:05Z' }));
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(result.current.stop).toBeDefined();
    await act(async () => {
      await result.current.stop!();
    });
    expect(mockStop).toHaveBeenCalledWith({}, 'r1');
    expect(result.current.messages[0]).toMatchObject({ id: 'r1', state: 'done', stoppedAt: '2026-12-12T10:00:05Z' });
    expect(result.current.stop).toBeUndefined();
  });

  it('another chat opened while it stopped: the stopped reply stays out of that one', async () => {
    mockMessages = [message({ id: 'r1', state: 'working' })];
    let answer: (m: ChatMessage) => void = () => {};
    mockStop.mockImplementation(() => new Promise<ChatMessage>((r) => (answer = r)));
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useThread(id), { initialProps: { id: 't1' } });
    await settle();
    let stopping: Promise<void> = Promise.resolve();
    await act(async () => {
      stopping = result.current.stop!();
    });
    mockMessages = [];
    await rerender({ id: 't2' });
    await settle();
    await act(async () => {
      answer(message({ id: 'r1', state: 'done', stoppedAt: '2026-12-12T10:00:05Z' }));
      await stopping;
    });
    expect(result.current.messages.find((m) => m.stoppedAt)).toBeUndefined();
  });

  it('offers nothing to stop when no reply is being written', async () => {
    mockMessages = [message({ id: 'r1' })];
    const { result } = await renderHook(() => useThread('t1'));
    await settle();
    expect(result.current.stop).toBeUndefined();
  });

  it('a stopped reply keeps its words and says «Detenida», quietly, where a finished one says «Hecho»', async () => {
    await render(<MessageView message={message({ steps: ['Leyendo la conversación', 'Escribiendo'], stoppedAt: '2026-12-12T10:00:05Z' })} mine={false} showAuthor names={[]} />);
    expect(screen.getByTestId('reply-stopped')).toBeTruthy();
    expect(screen.getByText('Detenida')).toBeTruthy();
    expect(screen.getByText(/Este mes vamos/)).toBeTruthy();
    expect(screen.queryByText(/Hecho/)).toBeNull();
    await render(<MessageView message={message({ steps: ['Escribiendo', '3 s'] })} mine={false} showAuthor names={[]} />);
    expect(screen.queryByText('Detenida')).toBeNull();
  });

  it('«Detener» sits on the reply being written, beside its agent, and stops it', async () => {
    const onStop = jest.fn(async () => {});
    await render(<MessageView message={message({ state: 'working' })} mine={false} showAuthor names={[]} onStop={onStop} />);
    await fireEvent.press(screen.getByLabelText('Detener la respuesta'));
    await settle();
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('no «Detener» on a reply that is done, nor on one the chat gave no stop', async () => {
    await render(<MessageView message={message()} mine={false} showAuthor names={[]} onStop={jest.fn(async () => {})} />);
    expect(screen.queryByLabelText('Detener la respuesta')).toBeNull();
    await render(<MessageView message={message({ state: 'working' })} mine={false} showAuthor names={[]} />);
    expect(screen.queryByLabelText('Detener la respuesta')).toBeNull();
  });

  it('says on the reply when it could not stop it', async () => {
    const onStop = jest.fn(async () => {
      throw Object.assign(new Error('a run is writing this reply'), { code: '55000' });
    });
    await render(<MessageView message={message({ state: 'working' })} mine={false} showAuthor names={[]} onStop={onStop} />);
    await fireEvent.press(screen.getByLabelText('Detener la respuesta'));
    await settle();
    expect(screen.getByTestId('stop-error').props.children).toEqual(['No se ha detenido. ', 'Está trabajando a fondo: esta respuesta no se puede detener.']);
  });
});
