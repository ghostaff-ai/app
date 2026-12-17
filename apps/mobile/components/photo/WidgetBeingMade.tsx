import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Text, View } from 'react-native';
import { useReducedMotion } from '@/lib/motion';
import { usePalette } from '@/lib/theme';

// A widget while its agent makes it (agent-photo.md, PR 5): its card with bars that rise one after another,
// over and over, and the words it was asked for. Still where the phone asks for less motion.

const BARS = [0.35, 0.6, 0.45, 0.8, 0.65, 1];

export function WidgetBeingMade({ agentName, words }: { agentName: string; words: string }) {
  const c = usePalette();
  const reduced = useReducedMotion();
  const rise = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) {
      rise.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(rise, { toValue: 1, duration: 1400, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }),
        Animated.delay(500),
        Animated.timing(rise, { toValue: 0, duration: 400, easing: Easing.in(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, rise]);
  return (
    <View testID="widget-being-made" accessible accessibilityLiveRegion="polite" accessibilityLabel={`${agentName} lo está creando: ${words}`} className="mb-2.5 rounded-2xl bg-card px-4 py-3.5">
      <Text className="text-footnote text-muted" numberOfLines={2}>
        {words}
      </Text>
      <View className="mt-3 h-20 flex-row items-end gap-2 overflow-hidden">
        {BARS.map((h, i) => {
          const start = i * 0.12;
          const grown = rise.interpolate({ inputRange: [start, start + 0.4], outputRange: [0, 1], extrapolate: 'clamp' });
          const height = 80 * h;
          // Slides up from under the edge: a transform, so the phone animates it on its own thread.
          // Its look is in its style: an animated view takes no colour classes.
          return <Animated.View key={i} testID="bar" style={{ flex: 1, height, borderRadius: 6, backgroundColor: c.muted, opacity: 0.35, transform: [{ translateY: Animated.multiply(Animated.subtract(1, grown), height) }] }} />;
        })}
      </View>
      <Text className="mt-2 text-caption text-muted">{agentName} lo está creando…</Text>
    </View>
  );
}
