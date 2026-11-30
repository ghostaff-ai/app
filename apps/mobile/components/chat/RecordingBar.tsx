import { useState } from 'react';
import { View } from 'react-native';

/** m:ss, as a recorder and a voice note show it. */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const BAR = 2.5;
const GAP = 2;

/** How many bars of the recording's wave fit in `width` points. */
export function barsThatFit(width: number): number {
  return Math.max(0, Math.floor((width + GAP) / (BAR + GAP)));
}

/**
 * The latest levels as bars, newest on the right, while recording. It draws as
 * many as fit its width, so the wave reaches across the bar on any screen: a
 * fixed count left it at half the bar on a phone.
 */
export function LiveWave({ levels, colour }: { levels: number[]; colour: string }) {
  const [width, setWidth] = useState(0);
  // Nothing until it has been measured; slice(-0) would be every level.
  const fit = barsThatFit(width);
  const shown = fit > 0 ? levels.slice(-fit) : [];
  return (
    <View
      testID="live-wave"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      className="h-6 flex-1 flex-row items-center justify-end overflow-hidden"
      style={{ gap: GAP }}
      accessibilityElementsHidden
    >
      {shown.map((l, i) => (
        <View key={i} style={{ width: BAR, height: Math.max(3, l * 22), borderRadius: 2, backgroundColor: colour }} />
      ))}
    </View>
  );
}
