import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, Platform, Text, View } from 'react-native';
import { useReducedMotion } from '@/lib/motion';

// The day floating at the top of a chat while the person scrolls, as in WhatsApp
// (chat-like-whatsapp.md): the day of the topmost message, gone a moment after
// the scrolling stops, and not there while that day's own pill is at the top.
// Its own component, driven through a ref, so scrolling redraws only it: the
// chat's list would redraw every row it shows if it rendered again.

/** The floating day stays this long after the scrolling stops. */
export const DAY_PILL_MS = 1500;

/** The day pill: between days in the list, and floating at the top while scrolling. */
export function DayPill({ label }: { label: string }) {
  return (
    <View className="rounded-lg bg-chip px-3 py-1">
      <Text className="text-footnote font-semibold text-muted">{label}</Text>
    </View>
  );
}

export interface FloatingDayHandle {
  /** The day of the topmost row on screen; null when that row is a day's own pill (or above the first). */
  top: (label: string | null) => void;
  /** The person scrolled: show it, and hide it DAY_PILL_MS after the last time. */
  scrolled: () => void;
}

export const FloatingDay = forwardRef<FloatingDayHandle>(function FloatingDay(_, ref) {
  const reduced = useReducedMotion();
  const [label, setLabel] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      top: setLabel,
      scrolled: () => {
        setShown(true);
        if (hide.current) clearTimeout(hide.current);
        hide.current = setTimeout(() => setShown(false), DAY_PILL_MS);
      },
    }),
    [],
  );
  useEffect(() => {
    if (reduced) fade.setValue(shown ? 1 : 0);
    else Animated.timing(fade, { toValue: shown ? 1 : 0, duration: 200, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [shown, reduced, fade]);
  useEffect(
    () => () => {
      if (hide.current) clearTimeout(hide.current);
    },
    [],
  );

  if (!label) return null;
  return (
    // Seen, not heard: the pills in the list say the same to a screen reader.
    <Animated.View
      testID="floating-day"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute left-0 right-0 top-2 items-center"
      style={{ opacity: fade, display: reduced && !shown ? 'none' : 'flex' }}
    >
      <DayPill label={label} />
    </Animated.View>
  );
});
