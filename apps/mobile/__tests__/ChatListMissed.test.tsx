import type { ChatMessage } from '@ghostaff/shared';
import { act, render, screen } from '@testing-library/react-native';
import { ChatList } from '@/components/chat/ChatList';

// Reading back, the round button counts what arrives meanwhile, never the older messages that load on the way up.
let mockScroll: (e: unknown) => void = () => {};
let mockProps: Record<string, unknown> = {};
jest.mock('@legendapp/list/react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    LegendList: React.forwardRef((p: { onScroll: (e: unknown) => void }, ref: unknown) => {
      mockScroll = p.onScroll;
      mockProps = p as never;
      React.useImperativeHandle(ref, () => ({ anchorVisibleContent: () => undefined }));
      return <View />;
    }),
  };
});
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));

const msg = (n: number): ChatMessage =>
  ({ id: `m${n}`, threadId: 't', authorKind: 'person', authorUserId: 'ana', authorAgentId: null, authorName: 'Ana', parts: [{ type: 'text', text: 'x' }], state: 'done', steps: [], createdAt: new Date(Date.parse('2026-12-07T10:00:00Z') + n * 1000).toISOString() }) as ChatMessage;

it('counts what arrives while reading back, and not what loads above', async () => {
  const reach = jest.fn();
  const props = { me: 'u', openedAt: null, readByAll: null, renderMessage: () => null, onReachStart: reach };
  const view = await render(<ChatList {...props} messages={[msg(10), msg(11)]} />);
  (mockProps.onStartReached as () => void)();
  expect(reach).toHaveBeenCalledTimes(1);
  await act(async () => mockScroll({ nativeEvent: { contentOffset: { y: 0 }, contentSize: { height: 5000 }, layoutMeasurement: { height: 500 } } }));
  await view.rerender(<ChatList {...props} messages={[msg(1), msg(2), msg(3), msg(10), msg(11)]} />);
  expect(screen.getByLabelText('Ir al final')).toBeOnTheScreen();
  await view.rerender(<ChatList {...props} messages={[msg(1), msg(2), msg(3), msg(10), msg(11), msg(12)]} />);
  expect(screen.getByLabelText('Ir al final, 1 nuevos')).toBeOnTheScreen();
  await view.rerender(<ChatList {...props} messages={[msg(1), msg(2), msg(3), msg(10), msg(11), msg(12), { ...msg(13), importKey: 'telegram:user1:1' }]} />);
  expect(screen.getByLabelText('Ir al final, 1 nuevos')).toBeOnTheScreen();
});

describe('the messages before the oldest loaded', () => {
  const scroll = (y: number) => act(async () => mockScroll({ nativeEvent: { contentOffset: { y }, contentSize: { height: 5000 }, layoutMeasurement: { height: 500 } } }));
  const open = async () => {
    const reach = jest.fn();
    const props = { me: 'u', openedAt: null, readByAll: null, renderMessage: () => null, onReachStart: reach };
    const view = await render(<ChatList {...props} messages={[msg(10), msg(11)]} />);
    return { reach, more: () => view.rerender(<ChatList {...props} messages={[msg(1), msg(10), msg(11)]} />) };
  };
  const finger = () => act(async () => (mockProps.onScrollBeginDrag as () => void)());

  it('are asked for as the person comes near it, once, and again with a new oldest', async () => {
    const { reach, more } = await open();
    await finger();
    await scroll(3000);
    expect(reach).not.toHaveBeenCalled();
    await scroll(1900);
    await scroll(1800);
    expect(reach).toHaveBeenCalledTimes(1);
    await more();
    await scroll(1700);
    expect(reach).toHaveBeenCalledTimes(2);
  });

  it('are not when the list moves by itself, nor at the newest', async () => {
    const { reach } = await open();
    await scroll(1000);
    expect(reach).not.toHaveBeenCalled();
    await finger();
    await act(async () => mockScroll({ nativeEvent: { contentOffset: { y: 900 }, contentSize: { height: 1450 }, layoutMeasurement: { height: 500 } } }));
    expect(reach).not.toHaveBeenCalled();
  });
});
