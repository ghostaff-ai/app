import { createContext, forwardRef, type ReactNode, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, PanResponder, Platform, useWindowDimensions, View } from 'react-native';
import { selection } from '@/lib/haptics';
import { newTouch, onMedia } from '@/lib/mediaTouch';
import { useReducedMotion } from '@/lib/motion';

// An agent's chat and its widgets on a phone, one at a time (agent-photo.md, PR 5): a swipe right brings
// the other one, from either, round and round (a swipe left too). Both stay mounted, so the chat keeps its
// place and what is half written. On a message a swipe right already replies (Message.tsx), so there the
// same swipe carried further drags the panes instead: `useSwapDrag`.

export type SwapSide = 'chat' | 'widgets';

export interface SwapHandle {
  go(side: SwapSide): void;
}

interface SwapDrag {
  /** The finger is `dx` past where the panes start to follow it. */
  drag(dx: number): void;
  /** The finger left: to the other pane, or back. */
  end(swap: boolean): void;
}

const SwapContext = createContext<SwapDrag | null>(null);

/** For a swipe that belongs to something in the chat and hands over to the panes once past it; null where nothing swaps. */
export const useSwapDrag = () => useContext(SwapContext);

const native = Platform.OS !== 'web';
const touchWeb = !native && typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const gestures = native || touchWeb;

/** iOS's own swipe back starts at the left edge: it stays the phone's. */
const EDGE = 28;

/** Whether a drag that ended here brings the other pane: far enough, or a quick flick. Pure. */
export function swaps(dx: number, vx: number, width: number): boolean {
  if (Math.abs(dx) > width * 0.3) return true;
  return Math.abs(dx) > 40 && Math.abs(vx) > 0.4 && Math.sign(dx) === Math.sign(vx);
}

export const SwapPanes = forwardRef<SwapHandle, { chat: ReactNode; widgets: ReactNode; side: SwapSide; onSide: (side: SwapSide) => void; focused: boolean }>(function SwapPanes(
  { chat, widgets, side, onSide, focused },
  ref,
) {
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const width = measured || windowWidth;
  const reduced = useReducedMotion();
  // Where the round is, in panes: even is the chat, odd the widgets; each swipe right adds one. The
  // pane that leaves jumps round to the other side only once it is out of sight.
  const base = useRef(side === 'widgets' ? 1 : 0);
  const at = useRef(new Animated.Value(base.current)).current;
  const live = useRef({ width, reduced, onSide });
  live.current = { width, reduced, onSide };

  const moves = useMemo(() => {
    const settle = (to: number) => {
      const changed = to !== base.current;
      base.current = to;
      if (changed) {
        selection();
        live.current.onSide(Math.abs(to % 2) === 1 ? 'widgets' : 'chat');
      }
      if (live.current.reduced) at.setValue(to);
      else Animated.timing(at, { toValue: to, duration: 220, useNativeDriver: native }).start();
    };
    const drag = (dx: number) => at.setValue(base.current + Math.max(-1, Math.min(1, dx / live.current.width)));
    return { settle, drag, end: (swap: boolean) => settle(base.current + (swap ? 1 : 0)) };
  }, [at]);

  useImperativeHandle(ref, () => ({ go: (to) => (Math.abs(base.current % 2) === 1) === (to === 'widgets') || moves.settle(base.current + 1) }), [moves]);

  // Android's back leaves the widgets for the chat before it leaves the agent.
  useEffect(() => {
    if (Platform.OS !== 'android' || side !== 'widgets' || !focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      moves.settle(base.current + 1);
      return true;
    });
    return () => sub.remove();
  }, [side, focused, moves]);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: newTouch,
        onMoveShouldSetPanResponder: (_, g) =>
          gestures && !onMedia() && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8 && !(Platform.OS === 'ios' && g.dx > 0 && g.x0 < EDGE),
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => moves.drag(g.dx),
        onPanResponderRelease: (_, g) => moves.settle(base.current + (swaps(g.dx, g.vx, live.current.width) ? Math.sign(g.dx) : 0)),
        onPanResponderTerminate: () => moves.settle(base.current),
      }),
    [moves],
  );

  const turn = Animated.modulo(at, 2);
  const chatX = turn.interpolate({ inputRange: [0, 1, 1.0001, 2], outputRange: [0, width, -width, 0] });
  const widgetsX = turn.interpolate({ inputRange: [0, 2], outputRange: [-width, width] });
  const pane = (which: SwapSide, x: typeof chatX, body: ReactNode) => {
    const hidden = side !== which;
    return (
      <Animated.View
        testID={`swap-${which}`}
        pointerEvents={hidden ? 'none' : 'auto'}
        aria-hidden={hidden}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, transform: [{ translateX: x }] }}
      >
        {body}
      </Animated.View>
    );
  };

  return (
    <SwapContext.Provider value={gestures ? moves : null}>
      <View testID="swap-panes" className="flex-1 overflow-hidden" onLayout={(e) => setMeasured(Math.round(e.nativeEvent.layout.width))} {...responder.panHandlers}>
        {pane('widgets', widgetsX, widgets)}
        {pane('chat', chatX, chat)}
      </View>
    </SwapContext.Provider>
  );
});
