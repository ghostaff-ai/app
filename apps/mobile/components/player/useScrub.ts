import { useMemo, useRef } from 'react';
import { type LayoutChangeEvent, PanResponder, type PanResponderGestureState } from 'react-native';

// Scrubbing along an audio's timeline, in the chat's waveform and the big player alike. Where the finger is goes by
// where it first touched plus how far it has moved since, both against the track's own width. A touch's `locationX`
// alone is relative to whatever child is under the finger (one bar of the waveform, the thumb), so reading it on
// every move made the position jump back to near the start while dragging (Álvaro, 2026-12-18). The children are
// drawn with `pointerEvents="none"`, so the first touch's `locationX` is the track's own.

/** Where along the track, 0 to 1, a finger is that first touched at `startX` and has moved `dx` since. */
export function scrubFraction(startX: number, dx: number, width: number): number {
  if (width <= 0) return 0;
  return Math.max(0, Math.min(1, (startX + dx) / width));
}

/** How far a finger goes before it is a drag, and its way is read. */
const SLOP = 8;

/**
 * The handlers for the track's View: `onMove` while the finger moves (and on the first touch), `onEnd` where it lifts.
 * One that sets off up or down is after the page, not the timeline: `onCancel`, and nothing it does then moves it.
 */
export function useScrub(onMove: (fraction: number) => void, onEnd: (fraction: number) => void, onCancel: () => void) {
  const width = useRef(0);
  const startX = useRef(0);
  const last = useRef(0);
  const move = useRef(onMove);
  move.current = onMove;
  const end = useRef(onEnd);
  end.current = onEnd;
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  const way = useRef<'unread' | 'along' | 'off'>('unread');

  const responder = useMemo(() => {
    const at = (g: PanResponderGestureState) => (last.current = scrubFraction(startX.current, g.dx, width.current));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e, g) => {
        startX.current = e.nativeEvent.locationX;
        way.current = 'unread';
        move.current(at(g));
      },
      onPanResponderMove: (_, g) => {
        if (way.current === 'unread' && Math.max(Math.abs(g.dx), Math.abs(g.dy)) > SLOP) {
          way.current = Math.abs(g.dy) > Math.abs(g.dx) ? 'off' : 'along';
          if (way.current === 'off') cancel.current();
        }
        if (way.current !== 'off') move.current(at(g));
      },
      onPanResponderRelease: (_, g) => {
        if (way.current !== 'off') end.current(at(g));
      },
      // Taken away all the same (a scroll on Android): it stays where the finger last was.
      onPanResponderTerminate: () => {
        if (way.current !== 'off') end.current(last.current);
      },
    });
  }, []);

  const onLayout = (e: LayoutChangeEvent) => {
    width.current = e.nativeEvent.layout.width;
  };
  return { panHandlers: responder.panHandlers, onLayout };
}
