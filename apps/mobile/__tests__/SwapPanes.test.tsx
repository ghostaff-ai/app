import { act, render, screen } from '@testing-library/react-native';
import { createRef, useState } from 'react';
import { Text } from 'react-native';
import { type SwapHandle, SwapPanes, type SwapSide, swaps, useSwapDrag } from '@/components/agent/SwapPanes';
import { SideScroll } from '@/components/SideScroll';
import { newTouch, onMedia } from '@/lib/mediaTouch';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => {}) }));

let drag: ReturnType<typeof useSwapDrag> = null;
function Chat() {
  drag = useSwapDrag();
  return <Text>el chat</Text>;
}
const ref = createRef<SwapHandle>();
function Screen() {
  const [side, setSide] = useState<SwapSide>('chat');
  return <SwapPanes ref={ref} side={side} onSide={setSide} focused chat={<Chat />} widgets={<Text>los widgets</Text>} />;
}

describe('an agent’s chat and its widgets on a phone', () => {
  it('a swipe past the point brings the widgets, and the same swipe again the chat', async () => {
    await render(<Screen />);
    expect(screen.getByText('el chat')).toBeOnTheScreen();
    expect(screen.queryByText('los widgets')).toBeNull(); // there, but hidden from everyone
    await act(async () => drag!.end(false));
    expect(screen.queryByText('los widgets')).toBeNull();
    await act(async () => drag!.end(true));
    expect(screen.getByText('los widgets')).toBeOnTheScreen();
    expect(screen.queryByText('el chat')).toBeNull();
    await act(async () => drag!.end(true));
    expect(screen.getByText('el chat')).toBeOnTheScreen();
  });

  it('going where it already is changes nothing', async () => {
    await render(<Screen />);
    await act(async () => ref.current!.go('chat'));
    expect(screen.getByText('el chat')).toBeOnTheScreen();
    await act(async () => ref.current!.go('widgets'));
    expect(screen.getByText('los widgets')).toBeOnTheScreen();
  });

  it('takes a long drag or a quick flick, not a short or a returning one', () => {
    expect(swaps(130, 0, 390)).toBe(true);
    expect(swaps(60, 0.8, 390)).toBe(true);
    expect(swaps(-60, -0.8, 390)).toBe(true);
    expect(swaps(60, 0.1, 390)).toBe(false);
    expect(swaps(60, -0.8, 390)).toBe(false);
  });
});

describe('a sideways row among the widgets', () => {
  const start = (n: { props: Record<string, unknown> }) => (n.props.onStartShouldSetResponderCapture as () => boolean)();
  it('keeps the swipe only when it has something to scroll', async () => {
    await render(<SideScroll testID="row" />);
    const row = screen.getByTestId('row');
    const sized = (room: number, content: number) => {
      row.props.onLayout({ nativeEvent: { layout: { width: room } } });
      row.props.onContentSizeChange(content, 40);
      newTouch();
      start(row);
      return onMedia();
    };
    expect(sized(300, 300)).toBe(false);
    expect(sized(300, 500)).toBe(true);
  });
});
