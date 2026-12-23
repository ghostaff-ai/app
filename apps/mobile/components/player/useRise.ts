import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, useWindowDimensions } from 'react-native';
import { useReducedMotion } from '@/lib/motion';

/** How far a player is dragged down before letting go closes it, in points; or this fast, in points per millisecond. */
const CLOSE_DISTANCE = 100;
const CLOSE_VELOCITY = 0.8;

/**
 * A player that rises from the bottom when `open` and goes back down on `dismiss`, or dragged by whatever takes `drag`.
 * `onHeight` says how tall it is, when it isn't the whole window.
 */
export function useRise(open: boolean, onClose: () => void) {
  const { height: whole } = useWindowDimensions();
  const still = useReducedMotion();
  const y = useRef(new Animated.Value(whole)).current;
  const [height, onHeight] = useState(whole);
  const tall = useRef(height);
  tall.current = height;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    y.setValue(still ? 0 : tall.current);
    if (!still) Animated.timing(y, { toValue: 0, duration: 260, useNativeDriver: true }).start();
  }, [open, still, y]);
  const dismiss = useMemo(
    () => () => {
      if (still) return closeRef.current();
      Animated.timing(y, { toValue: tall.current, duration: 200, useNativeDriver: true }).start(() => closeRef.current());
    },
    [still, y],
  );
  const drag = useMemo(
    () =>
      PanResponder.create({
        // A drag that goes down more than sideways; the scrubber keeps its own (it refuses to let go).
        onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > CLOSE_DISTANCE || g.vy > CLOSE_VELOCITY) dismiss();
          else Animated.spring(y, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => Animated.spring(y, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [y, dismiss],
  );
  return { y, height, dismiss, drag: drag.panHandlers, onHeight };
}
