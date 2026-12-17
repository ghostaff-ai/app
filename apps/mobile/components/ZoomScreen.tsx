import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, useWindowDimensions } from 'react-native';
import { useReducedMotion } from '@/lib/motion';
import { startOf, zoomOrigin } from '@/lib/zoom';

const OPEN_MS = 260;
const CLOSE_MS = 200;

/**
 * A screen that grows out of the card that opened it, over the screen it was on, and shrinks back into it
 * (decision-in-chat.md, decision 3). `close` runs the way back, then `onClosed`. With less motion asked for,
 * or no card to grow from, it is simply there.
 */
export function ZoomScreen({ children, onClosed }: { children: (close: () => void) => ReactNode; onClosed: () => void }) {
  const reduced = useReducedMotion();
  const screen = useWindowDimensions();
  const [origin] = useState(zoomOrigin);
  const still = reduced || !origin;
  const t = useRef(new Animated.Value(still ? 1 : 0)).current;
  const closing = useRef(false);
  const native = Platform.OS !== 'web';

  useEffect(() => {
    if (still) {
      t.setValue(1);
      return;
    }
    const a = Animated.timing(t, { toValue: 1, duration: OPEN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: native });
    a.start();
    return () => a.stop();
  }, [still, t, native]);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (still) return onClosed();
    Animated.timing(t, { toValue: 0, duration: CLOSE_MS, easing: Easing.in(Easing.cubic), useNativeDriver: native }).start(() => onClosed());
  }, [still, t, native, onClosed]);

  const s = origin ? startOf(origin, screen) : { scale: 1, dx: 0, dy: 0 };
  const between = (a: number, b: number) => t.interpolate({ inputRange: [0, 1], outputRange: [a, b] });
  return (
    <Animated.View
      testID="zoom-screen"
      style={{
        flex: 1,
        overflow: 'hidden',
        borderRadius: still ? 0 : between(28, 0),
        opacity: t.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] }),
        transform: [{ translateX: between(s.dx, 0) }, { translateY: between(s.dy, 0) }, { scale: between(s.scale, 1) }],
      }}
    >
      {children(close)}
    </Animated.View>
  );
}
