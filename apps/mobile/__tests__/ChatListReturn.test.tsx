import type { ChatMessage } from '@ghostaff/shared';
import { act, render } from '@testing-library/react-native';
import { ChatList } from '@/components/chat/ChatList';

// Back from a screen opened over the chat (a decision's card, zoomed), the list is where the person left it.
let mockScroll: (e: unknown) => void = () => {};
let mockFocus: () => void | (() => void) = () => {};
const mockEnd = jest.fn();
const mockKey = jest.fn();
jest.mock('@legendapp/list/react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    LegendList: React.forwardRef((p: { onScroll: (e: unknown) => void }, ref: unknown) => {
      mockScroll = p.onScroll;
      React.useImperativeHandle(ref, () => ({ anchorVisibleContent: () => ({ key: 'm1', offset: 12 }), scrollToEnd: mockEnd, scrollToKey: mockKey }));
      return <View />;
    }),
  };
});
jest.mock('expo-router', () => ({
  useFocusEffect: (f: () => void) => {
    mockFocus = f;
  },
}));

const message = { id: 'm1', threadId: 't', authorKind: 'person', authorUserId: 'ana', authorAgentId: null, authorName: 'Ana', parts: [{ type: 'text', text: 'x' }], state: 'done', steps: [], createdAt: '2026-12-17T10:00:00Z' } as unknown as ChatMessage;
const scrolledTo = (below: number) => ({ nativeEvent: { contentOffset: { y: 1000 - below }, contentSize: { height: 1500 }, layoutMeasurement: { height: 500 } } });

it.each([
  [0, 'the end'],
  [100, 'the message at the top'],
])('left %i px from the end, it goes back to %s', async (below, where) => {
  jest.useFakeTimers();
  mockEnd.mockClear();
  mockKey.mockClear();
  try {
    await render(<ChatList messages={[message]} me="ana" openedAt={null} readByAll={null} renderMessage={() => null} />);
    const leave = mockFocus() as () => void;
    await act(async () => mockScroll(scrolledTo(below)));
    leave();
    mockFocus();
    await act(async () => jest.advanceTimersByTime(400));
    if (where === 'the end') {
      expect(mockEnd).toHaveBeenCalled();
      expect(mockKey).not.toHaveBeenCalled();
    } else {
      expect(mockKey).toHaveBeenCalledWith({ key: 'm1', viewOffset: -12, animated: false });
      expect(mockEnd).not.toHaveBeenCalled();
    }
  } finally {
    jest.useRealTimers();
  }
});
