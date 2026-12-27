import { type ComponentRef, useMemo, useRef } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

/** A page a widget is carried over: how far it is scrolled, where it is on screen, and a way to move it. */
export interface PageScroll {
  offset(): number;
  view(then: (view: { top: number; bottom: number }) => void): void;
  scrollBy(dy: number): void;
}

/** What a ScrollView takes to be moved from inside it, and the page as what is on it sees it. */
export function usePageScroll() {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  return useMemo(() => {
    let offset = 0;
    let content = 0;
    let visible = 0;
    const page: PageScroll = {
      offset: () => offset,
      view: (then) => ref.current?.getNativeScrollRef()?.measureInWindow((_x, y, _w, h) => then({ top: y, bottom: y + h })),
      scrollBy: (dy) => {
        const next = Math.max(0, Math.min(content - visible, offset + dy));
        if (next === offset) return;
        // Counted here too: the page says where it is a frame late.
        offset = next;
        ref.current?.scrollTo({ y: next, animated: false });
      },
    };
    const props = {
      ref,
      scrollEventThrottle: 16,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset = e.nativeEvent.contentOffset.y;
      },
      onContentSizeChange: (_w: number, h: number) => {
        content = h;
      },
      onLayout: (e: LayoutChangeEvent) => {
        visible = e.nativeEvent.layout.height;
      },
    };
    return { page, props };
  }, []);
}
