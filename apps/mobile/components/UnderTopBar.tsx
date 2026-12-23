import { type ReactNode, useMemo, useState } from 'react';
import { type LayoutChangeEvent, Platform, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Screens with `bar` above them while there is one: the bar takes the top of the screen (under the clock, in
 * `className`'s colour), and the screens start below it. On an iPhone the screens are told they no longer touch the
 * clock. Android's native header always adds the clock's height itself (react-native-screens, edge to edge), so
 * there the screens keep their inset and start that much higher, under the bar, which is drawn over them. One can
 * hold another (the connection's line over the player's bar).
 */
export function UnderTopBar({ bar, className = 'bg-surface', children }: { bar: ReactNode; className?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  const android = Platform.OS === 'android';
  const shown = !!bar;
  // The same tree with or without the bar: the screens under it must not be drawn anew when it comes or goes.
  const below = useMemo(() => (shown && !android ? { ...insets, top: 0 } : insets), [shown, insets, android]);
  const offset = shown ? (android ? Math.max(0, height - insets.top) : height) : 0;
  return (
    <View className="flex-1">
      <SafeAreaInsetsContext.Provider value={below}>
        <View className="flex-1" style={{ paddingTop: offset }}>
          {children}
        </View>
      </SafeAreaInsetsContext.Provider>
      {shown ? (
        <View
          onLayout={(e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height)}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top }}
          className={className}
        >
          {bar}
        </View>
      ) : null}
    </View>
  );
}
