import type { Agent, ChatMessage, Reaction } from '@ghostaff/shared';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo, Animated, Text } from 'react-native';
import { ChatList, DAY_PILL_MS } from '@/components/chat/ChatList';
import { MessageView } from '@/components/chat/Message';
import { actionsFor, MessageMenu } from '@/components/chat/MessageMenu';
import { SelectText } from '@/components/chat/SelectText';
import { audioChain, chatRows, dayOfRow } from '@/lib/chat';
import { useMessageActions } from '@/lib/hooks/useMessageActions';
import { finger } from '../test/touches';

// The WhatsApp and Telegram details of the chat (chat-like-whatsapp.md, Álvaro, 2026-12-12, second
// round): the phone's taps, 👍 on a double tap, «Seleccionar texto», the floating day, and which
// audio follows which.

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true } }));

// The list stands in as its rows, drawn, with the props the test needs to drive it.
let mockListProps: Record<string, any> = {};
jest.mock('@legendapp/list/react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    LegendList: React.forwardRef((p: Record<string, any>, ref: unknown) => {
      mockListProps = p;
      React.useImperativeHandle(ref, () => ({ scrollToIndex: jest.fn(), scrollToEnd: jest.fn(), scrollToOffset: jest.fn(), scrollToKey: jest.fn(), anchorVisibleContent: () => undefined }));
      return <View>{p.data.map((item: unknown) => <View key={p.keyExtractor(item)}>{p.renderItem({ item })}</View>)}</View>;
    }),
  };
});

const msg = (p: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'm1',
  threadId: 't1',
  authorKind: 'person',
  authorUserId: 'ana',
  authorAgentId: null,
  authorName: 'Ana',
  parts: [{ type: 'text', text: 'Mañana abro yo' }],
  state: 'done',
  steps: [],
  createdAt: new Date().toISOString(),
  ...p,
});
const voice = (path: string) => ({ type: 'voice' as const, path, mediaType: 'audio/mp4', durationMs: 4000, transcription: 'done' as const });

beforeEach(() => jest.clearAllMocks());

describe('the phone\'s taps', () => {
  it('ticks once when a swipe crosses the point where it replies, again if it comes back and crosses again, and replies on letting go', async () => {
    const onReply = jest.fn();
    await render(<MessageView message={msg()} mine={false} showAuthor names={[]} onReply={onReply} />);
    const f = await finger(screen.getByTestId('swipe-to-reply'));
    await f.to(40);
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    await f.to(70);
    await f.to(75);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    await f.to(30);
    await f.to(72);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
    expect(onReply).not.toHaveBeenCalled();
    await f.up();
    expect(onReply).toHaveBeenCalledTimes(1);
  });

  it('doesn\'t tick or reply for a swipe that stays short of it', async () => {
    const onReply = jest.fn();
    await render(<MessageView message={msg()} mine={false} showAuthor names={[]} onReply={onReply} />);
    const f = await finger(screen.getByTestId('swipe-to-reply'));
    await f.to(50);
    await f.up();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    expect(onReply).not.toHaveBeenCalled();
  });

  it('taps lightly as the message menu opens', async () => {
    const { result } = await renderHook(() => useMessageActions({ ...hookBase }));
    await act(async () => result.current.itemProps(msg()).onMenu?.());
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
  });
});

const noop = async () => {};
const hookBase = {
  messages: [msg()],
  reactions: [] as Reaction[],
  actions: { edit: noop, remove: noop, react: jest.fn(async (_id: string, _emoji: string | null, _me: string) => {}), pin: noop, forward: async () => 'x' },
  me: 'bea',
  canWrite: true,
  pinned: null,
  agents: [] as Agent[],
  send: noop,
  jumpTo: () => {},
  onError: () => {},
};

describe('a double tap on a bubble reacts 👍, as in Telegram', () => {
  const reaction = (emoji: string, userId = 'bea'): Reaction => ({ messageId: 'm1', userId, emoji }) as Reaction;

  it('makes 👍 yours, replaces another reaction of yours with it, and takes it away when it was already 👍', async () => {
    const react = jest.fn(async (_id: string, _emoji: string | null, _me: string) => {});
    const actions = { ...hookBase.actions, react };
    const { result, rerender } = await renderHook((reactions: Reaction[]) => useMessageActions({ ...hookBase, actions, reactions }), { initialProps: [reaction('👍', 'ana')] });
    await act(async () => result.current.itemProps(msg()).onDoubleTap?.());
    expect(react).toHaveBeenLastCalledWith('m1', '👍', 'bea');
    await rerender([reaction('❤️')]);
    await act(async () => result.current.itemProps(msg()).onDoubleTap?.());
    expect(react).toHaveBeenLastCalledWith('m1', '👍', 'bea');
    await rerender([reaction('👍')]);
    await act(async () => result.current.itemProps(msg()).onDoubleTap?.());
    expect(react).toHaveBeenLastCalledWith('m1', null, 'bea');
  });

  it('isn\'t there on a deleted message, an agent\'s reply still being written, or for someone who may only read', async () => {
    const { result } = await renderHook(() => useMessageActions({ ...hookBase }));
    expect(result.current.itemProps(msg({ deletedAt: new Date().toISOString() })).onDoubleTap).toBeUndefined();
    expect(result.current.itemProps(msg({ authorKind: 'agent', state: 'working' })).onDoubleTap).toBeUndefined();
    const reader = await renderHook(() => useMessageActions({ ...hookBase, canWrite: false }));
    expect(reader.result.current.itemProps(msg()).onDoubleTap).toBeUndefined();
  });

  it('fires on two taps within 300 ms on the bubble, never on one, nor on two far apart', async () => {
    const now = jest.spyOn(Date, 'now');
    const onDoubleTap = jest.fn();
    await render(<MessageView message={msg()} mine={false} showAuthor names={[]} onDoubleTap={onDoubleTap} />);
    const bubble = screen.getByTestId('bubble');
    now.mockReturnValue(1000);
    await fireEvent.press(bubble);
    expect(onDoubleTap).not.toHaveBeenCalled();
    now.mockReturnValue(1500);
    await fireEvent.press(bubble);
    expect(onDoubleTap).not.toHaveBeenCalled();
    now.mockReturnValue(1750);
    await fireEvent.press(bubble);
    expect(onDoubleTap).toHaveBeenCalledTimes(1);
    // A third quick tap starts a new pair rather than reacting again.
    now.mockReturnValue(1900);
    await fireEvent.press(bubble);
    expect(onDoubleTap).toHaveBeenCalledTimes(1);
    now.mockRestore();
  });

  it('works on a message of only emoji, and leaves a quote\'s own tap alone', async () => {
    const onDoubleTap = jest.fn();
    await render(<MessageView message={msg({ parts: [{ type: 'text', text: '🎉' }] })} mine={false} showAuthor names={[]} onDoubleTap={onDoubleTap} />);
    await fireEvent.press(screen.getByTestId('emoji-message'));
    await fireEvent.press(screen.getByTestId('emoji-message'));
    expect(onDoubleTap).toHaveBeenCalledTimes(1);

    const onQuotePress = jest.fn();
    const quoted = msg({ parts: [{ type: 'quote', messageId: 'm0', authorName: 'Bea', text: 'Lo vemos', kind: 'text' } as never, { type: 'text', text: 'Vale' }] });
    await render(<MessageView message={quoted} mine={false} showAuthor names={[]} onDoubleTap={onDoubleTap} onQuotePress={onQuotePress} />);
    await fireEvent.press(screen.getByLabelText('Responde a Bea: Lo vemos'));
    await fireEvent.press(screen.getByLabelText('Responde a Bea: Lo vemos'));
    expect(onQuotePress).toHaveBeenCalledTimes(2);
    expect(onDoubleTap).toHaveBeenCalledTimes(1);
  });

  it('isn\'t on the bubble of an agent\'s reply still being written', async () => {
    const onDoubleTap = jest.fn();
    const working = msg({ authorKind: 'agent', authorUserId: null, authorAgentId: 'a1', authorName: 'Finanzas', state: 'working' });
    await render(<MessageView message={working} mine={false} showAuthor names={[]} onDoubleTap={onDoubleTap} />);
    await fireEvent.press(screen.getByTestId('bubble'));
    await fireEvent.press(screen.getByTestId('bubble'));
    expect(onDoubleTap).not.toHaveBeenCalled();
  });
});

describe('«Seleccionar texto»', () => {
  it('is offered beside «Copiar», only when the message has text', () => {
    const base = { canWrite: true, pinned: false, canForward: false, me: 'bea' };
    expect(actionsFor(msg(), base)).toEqual(['reply', 'copy', 'select', 'pin']);
    expect(actionsFor(msg({ parts: [voice('p')] }), base)).not.toContain('select');
    expect(actionsFor(msg({ parts: [{ type: 'text', text: '  ' }] }), base)).not.toContain('select');
  });

  it('opens the message\'s raw words on a page of their own, selectable, with a labelled way to close it', async () => {
    const raw = 'El **martes** cerramos:\n\n- IVA\n- nóminas';
    const { result } = await renderHook(() => useMessageActions({ ...hookBase, messages: [msg({ parts: [{ type: 'text', text: raw }] })] }));
    await render(<>{result.current.overlays}</>);
    expect(screen.queryByTestId('select-text')).toBeNull();
    // Hold the message, then «Seleccionar texto» in its menu.
    await act(async () => result.current.itemProps(msg({ parts: [{ type: 'text', text: raw }] })).onMenu?.());
    await screen.rerender(<>{result.current.overlays}</>);
    await fireEvent.press(screen.getByLabelText('Seleccionar texto'));
    await screen.rerender(<>{result.current.overlays}</>);
    const words = screen.getByText(raw);
    expect(words.props.selectable).toBe(true);
    await fireEvent.press(screen.getByLabelText('Cerrar'));
    await screen.rerender(<>{result.current.overlays}</>);
    expect(screen.queryByTestId('select-text')).toBeNull();
  });

  it('draws nothing while closed', async () => {
    await render(<SelectText text={null} onClose={() => {}} />);
    expect(screen.queryByTestId('select-text')).toBeNull();
  });

  it('shows the menu entry with its label', async () => {
    const onAction = jest.fn();
    await render(<MessageMenu message={msg()} actions={['copy', 'select']} myReaction={null} canReact={false} onReact={() => {}} onAction={onAction} onClose={() => {}} />);
    await fireEvent.press(screen.getByLabelText('Seleccionar texto'));
    expect(onAction).toHaveBeenCalledWith('select');
  });
});

describe('the floating day', () => {
  const day = (iso: string, id: string) => msg({ id, createdAt: iso, parts: [{ type: 'text', text: id }] });
  const messages = [day('2026-11-02T10:00:00', 'a'), day('2026-11-02T11:00:00', 'b'), day('2026-11-05T10:00:00', 'c'), day('2026-11-05T11:00:00', 'd')];
  const rowsOf = () => chatRows(messages, { me: 'u', readAt: null });

  it('names the day a row sits under', () => {
    const rows = rowsOf();
    const label = (key: string) => dayOfRow(rows, rows.findIndex((r) => r.key === key));
    expect(label('b')).toBe(label('a'));
    expect(label('d')).toBe(label('c'));
    expect(label('a')).not.toBe(label('c'));
    expect(dayOfRow([], 0)).toBeNull();
  });

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const props = { messages, me: 'u', openedAt: null, readByAll: null, renderMessage: (row: { message: ChatMessage }) => <Text>{row.message.id}</Text> };
  const scroll = () => act(async () => mockListProps.onScroll({ nativeEvent: { contentOffset: { y: 0 }, contentSize: { height: 2000 }, layoutMeasurement: { height: 600 } } }));
  const topIs = (key: string) => act(async () => mockListProps.onViewableItemsChanged({ viewableItems: [key, 'd'].map((k) => ({ index: mockListProps.data.findIndex((r: { key: string }) => r.key === k), isViewable: true })) }));
  const pill = () => screen.queryByTestId('floating-day', { includeHiddenElements: true });

  /** Whether the floating day is drawn, with the phone asking for less motion (shown and hidden, never faded). */
  const shown = () => pill()?.props.style.display !== 'none';
  const reduceMotion = (on = true) => jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(on);

  it('shows the day of the topmost message while the person scrolls, and goes 1.5 s after they stop', async () => {
    reduceMotion();
    await render(<ChatList {...props} />);
    const rows = rowsOf();
    const labelOf = (key: string) => dayOfRow(rows, rows.findIndex((r) => r.key === key))!;
    await topIs('b');
    expect(shown()).toBe(false);
    await act(async () => mockListProps.onScrollBeginDrag());
    await scroll();
    expect(shown()).toBe(true);
    expect(within(pill()!).getByText(labelOf('b'), { includeHiddenElements: true })).toBeTruthy();
    await topIs('c');
    expect(within(pill()!).getByText(labelOf('c'), { includeHiddenElements: true })).toBeTruthy();
    // Still scrolling: it stays.
    await act(async () => jest.advanceTimersByTime(DAY_PILL_MS - 200));
    await scroll();
    await act(async () => jest.advanceTimersByTime(DAY_PILL_MS - 200));
    expect(shown()).toBe(true);
    await act(async () => jest.advanceTimersByTime(300));
    expect(shown()).toBe(false);
  });

  it('stays away while the list moves by itself, with no finger on it (opening at the newest, a jump to a quote)', async () => {
    reduceMotion();
    await render(<ChatList {...props} />);
    await topIs('b');
    await scroll();
    expect(shown()).toBe(false);
  });

  it('fades in and out, unless the phone asks for less motion', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    reduceMotion(false);
    await render(<ChatList {...props} />);
    await topIs('b');
    await act(async () => mockListProps.onScrollBeginDrag());
    await scroll();
    expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 1 }));
    // Drawn while it fades: the fade is what hides it.
    expect(shown()).toBe(true);
    await act(async () => jest.advanceTimersByTime(DAY_PILL_MS));
    expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 0 }));
    reduceMotion();
    await render(<ChatList {...props} />);
    // Until the phone has answered whether it wants less motion, nothing is shown to fade anyway.
    timing.mockClear();
    await act(async () => mockListProps.onScrollBeginDrag());
    await scroll();
    expect(shown()).toBe(true);
    expect(timing).not.toHaveBeenCalled();
  });
});

describe('which audio follows which', () => {
  it('chains a message\'s audios, then the first of the very next message; a message without one, or a deleted one, ends the run', () => {
    const agentAudio = (path: string) => ({ type: 'audio' as const, path, mediaType: 'audio/mpeg', title: 'Resumen', durationMs: 1000 });
    const chain = audioChain([
      msg({ id: '1', parts: [voice('a')] }),
      msg({ id: '2', parts: [voice('b')] }),
      msg({ id: '3', authorKind: 'agent', parts: [agentAudio('c'), agentAudio('d')] as never }),
      msg({ id: '4', parts: [{ type: 'text', text: 'hola' }] }),
      msg({ id: '5', parts: [voice('e')] }),
      msg({ id: '6', parts: [voice('f')], deletedAt: new Date().toISOString() }),
      msg({ id: '7', parts: [voice('g')] }),
    ]);
    expect(Object.fromEntries(chain)).toEqual({ a: 'b', b: 'c', c: 'd' });
  });
});
