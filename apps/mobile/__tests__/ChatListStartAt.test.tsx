import type { ChatMessage } from '@ghostaff/shared';
import { act, render } from '@testing-library/react-native';
import { ChatList } from '@/components/chat/ChatList';

// A card's «Ver en el chat» opens the chat at its message (card-screen.md, PR 4): once its row is there,
// however late the messages arrive, and only once.
const mockScrollToIndex = jest.fn();
jest.mock('@legendapp/list/react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    LegendList: React.forwardRef((_p: unknown, ref: unknown) => {
      React.useImperativeHandle(ref, () => ({ scrollToIndex: mockScrollToIndex, scrollToEnd: jest.fn(), scrollToOffset: jest.fn(), scrollToKey: jest.fn() }));
      return <View />;
    }),
  };
});
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));

const msg = (id: string): ChatMessage =>
  ({ id, threadId: 't', authorKind: 'agent', authorUserId: null, authorAgentId: 'g', authorName: 'Finanzas', parts: [{ type: 'text', text: id }], state: 'done', steps: [], createdAt: '2026-12-07T10:00:00Z' }) as ChatMessage;

beforeEach(() => {
  jest.useFakeTimers();
  mockScrollToIndex.mockClear();
});
afterEach(() => jest.useRealTimers());

describe('opening a chat at a message', () => {
  it('waits for the message to arrive, goes to it once, and not again as more arrive', async () => {
    const props = { me: 'u', openedAt: null, readByAll: null, renderMessage: () => null, startAt: 'm2' };
    const view = await render(<ChatList {...props} messages={[]} />);
    await act(() => jest.advanceTimersByTime(500));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
    await view.rerender(<ChatList {...props} messages={[msg('m1'), msg('m2')]} />);
    // Rows that change before it goes put it off, never lose it.
    await view.rerender(<ChatList {...props} messages={[msg('m1'), msg('m2'), msg('m3')]} />);
    await act(() => jest.advanceTimersByTime(500));
    expect(mockScrollToIndex).toHaveBeenCalledTimes(1);
    expect(mockScrollToIndex.mock.calls[0]![0]).toMatchObject({ animated: true });
    await view.rerender(<ChatList {...props} messages={[msg('m1'), msg('m2'), msg('m3'), msg('m4')]} />);
    await act(() => jest.advanceTimersByTime(500));
    expect(mockScrollToIndex).toHaveBeenCalledTimes(1);
  });
});
