import { useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { usePalette } from '@/lib/theme';

/** The chat's backdrop: lavender, lightest at the bottom, where the last messages are. It stays still while the list scrolls. */
export function Wallpaper() {
  const c = usePalette();
  // Per instance: on web, background screens stay mounted and a shared id could resolve to a hidden gradient.
  const gradientId = `chat-ground-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <Svg testID="chat-wallpaper" width="100%" height="100%" pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={gradientId} x1="0" y1="0" x2="0.25" y2="1">
          <Stop offset="0" stopColor={c.chatTop} />
          <Stop offset="0.5" stopColor={c.chat} />
          <Stop offset="1" stopColor={c.chatBottom} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
    </Svg>
  );
}
