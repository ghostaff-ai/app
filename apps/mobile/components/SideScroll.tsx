import { useRef } from 'react';
import { ScrollView, type ScrollViewProps } from 'react-native';
import { claimTouch } from '@/lib/mediaTouch';

/**
 * A row that scrolls sideways among an agent's widgets: a finger on it is its own, so it never swaps the widgets
 * for the chat (SwapPanes). One whose content fits has nothing to scroll, and leaves the swipe alone.
 */
export function SideScroll(props: ScrollViewProps) {
  const room = useRef(0);
  const content = useRef(0);
  return (
    <ScrollView
      {...props}
      horizontal
      onLayout={(e) => {
        room.current = e.nativeEvent.layout.width;
      }}
      onContentSizeChange={(w) => {
        content.current = w;
      }}
      onStartShouldSetResponderCapture={() => content.current > room.current + 1 && claimTouch()}
    />
  );
}
