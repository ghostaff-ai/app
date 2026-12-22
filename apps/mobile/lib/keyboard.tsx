import { type ReactElement, type ReactNode, type RefObject, useEffect, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, type RefreshControlProps, ScrollView, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePalette } from './theme';
import type { Room, Scroller } from './room';

// The web's twin of keyboard.native.tsx: no on-screen keyboard to follow.

export function KeyboardRoot({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function KeyboardColumn({ children }: { children: ReactNode; offset?: number; padsSafeArea?: boolean }) {
  return <View style={{ flex: 1 }}>{children}</View>;
}

/** Nothing to close on the web. */
export async function dismissKeyboard(): Promise<void> {}

export function KeyboardForm({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
      {footer ? (
        <View className="bg-surface" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

export function KeyboardFloat({
  children,
  footer,
  refreshControl,
  onScroll,
  clear,
  onRoom,
  scrollRef,
}: {
  children: ReactNode;
  footer: ReactNode;
  refreshControl?: ReactElement<RefreshControlProps>;
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** No backdrop behind the footer: the page shows around its buttons (keyboard.native.tsx). */
  clear?: boolean;
  /** The height the page shows in, and how much of its bottom the footer covers. */
  onRoom?: (room: Room) => void;
  /** To scroll the page from a button in it. */
  scrollRef?: RefObject<Scroller | null>;
}) {
  const insets = useSafeAreaInsets();
  const c = usePalette();
  const [footerHeight, setFooterHeight] = useState(0);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (height && footerHeight) onRoom?.({ height, footer: footerHeight });
  }, [height, footerHeight, onRoom]);
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={(page) => {
          if (scrollRef) scrollRef.current = page;
        }}
        testID="focus-scroll"
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: footerHeight }}
        refreshControl={refreshControl}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        {children}
      </ScrollView>
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}>
        {clear ? null : <Fade />}
        <View pointerEvents="box-none" style={{ paddingBottom: Math.max(insets.bottom, 12), backgroundColor: clear ? undefined : c.surface }}>
          {footer}
        </View>
      </View>
    </View>
  );
}

/** The page fading into the floating footer, so what scrolls under it doesn't end on a hard line. */
function Fade() {
  const c = usePalette();
  return (
    <Svg pointerEvents="none" width="100%" height={FADE} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.surface} stopOpacity={0} />
          <Stop offset="1" stopColor={c.surface} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height={FADE} fill="url(#fade)" />
    </Svg>
  );
}

const FADE = 32;
