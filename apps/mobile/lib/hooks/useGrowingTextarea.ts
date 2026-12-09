import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { Platform } from 'react-native';

/** The part of a web `<textarea>` that sizing it needs. */
export interface Textarea {
  style: { height: string };
  scrollHeight: number;
  scrollTop: number;
  clientWidth: number;
}

/**
 * Sizes a textarea to its text: height `auto` first so it can shrink, then its content's height. The CSS
 * `max-height` caps it, and past that it scrolls; the scroll position survives the measuring.
 */
export function fitTextarea(node: Textarea): void {
  const scrollTop = node.scrollTop;
  node.style.height = 'auto';
  node.style.height = `${node.scrollHeight}px`;
  node.scrollTop = scrollTop;
}

/**
 * On the web a multiline TextInput is a `<textarea>` of fixed rows that never grows; native grows by itself.
 * This makes it grow with the text, and shrink when lines are deleted or the text is sent or replaced, whether
 * typed or set by code (a draft, an emoji, a mention). It refits when the field remounts or the window's width
 * changes the wrapping. Elsewhere it does nothing.
 */
export function useGrowingTextarea(ref: RefObject<unknown>, text: string): void {
  const last = useRef<{ node: unknown; text: string; width: number } | null>(null);

  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = ref.current as Textarea | null;
    if (!node?.style) return;
    const prev = last.current;
    if (prev && prev.node === node && prev.text === text && prev.width === node.clientWidth) return;
    fitTextarea(node);
    last.current = { node, text, width: node.clientWidth };
  });

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window?.addEventListener !== 'function') return;
    const refit = () => {
      const node = ref.current as Textarea | null;
      if (node?.style) fitTextarea(node);
    };
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, [ref]);
}
