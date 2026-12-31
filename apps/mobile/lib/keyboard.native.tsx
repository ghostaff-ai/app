import { type ReactElement, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type RefreshControlProps, View } from 'react-native';
import {
  KeyboardAvoidingView,
  KeyboardAwareScrollView,
  KeyboardController,
  KeyboardProvider,
  KeyboardStickyView,
} from 'react-native-keyboard-controller';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePalette } from './theme';
import type { Room, Scroller } from './room';

// The phone's keyboard, followed frame by frame (react-native-keyboard-controller,
// team-chat.md decision 1). The web has no on-screen keyboard to follow:
// keyboard.tsx is its plain twin.

export function KeyboardRoot({ children }: { children: ReactNode }) {
  return <KeyboardProvider>{children}</KeyboardProvider>;
}

/**
 * A column whose bottom (a composer) rides on top of the keyboard. `offset`: the header's height above it.
 * `padsSafeArea`: its last child leaves the home indicator's room under itself (Composer). The keyboard covers
 * that room, so the column rises by that much less, or it shows as a gap between the box and the keyboard.
 */
export function KeyboardColumn({ children, offset = 0, padsSafeArea = false }: { children: ReactNode; offset?: number; padsSafeArea?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView testID="keyboard-column" behavior="padding" keyboardVerticalOffset={padsSafeArea ? offset - insets.bottom : offset} style={{ flex: 1 }}>
      {children}
    </KeyboardAvoidingView>
  );
}

/**
 * Closes the keyboard and waits until it is gone, before moving on to another
 * screen. A KeyboardColumn that mounts while the keyboard is still closing can
 * miss its last event and keep the keyboard's padding after it has gone: the
 * library takes the keyboard's state when it mounts, but its event handler
 * only reaches the UI thread later, and the events in between are lost
 * (react-native-keyboard-controller 1.22.7 to 1.24.0, issue #1800). The next
 * screen stays squeezed into the top half. Never waits more than a second.
 */
export async function dismissKeyboard(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, 1000);
  });
  try {
    await Promise.race([KeyboardController.dismiss(), giveUp]);
  } finally {
    clearTimeout(timer);
  }
}

/** Space between the keyboard and the footer, and between the footer and the field being typed in. */
const GAP = 12;

/**
 * A page that scrolls, with fields in it and its buttons pinned to the bottom (a
 * decision and its note). The buttons ride on top of the keyboard and the field
 * being typed in, caret included, scrolls into sight above them. A column
 * (KeyboardColumn) can't do this: it only shrinks, and a field near the end of a
 * long page stays below the fold, under the keyboard.
 */
export function KeyboardForm({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [footerHeight, setFooterHeight] = useState(0);
  // Under the buttons: the home indicator's safe area, or the keyboard once it is up.
  const bottom = Math.max(insets.bottom, GAP);
  const lift = bottom - GAP;
  return (
    <View style={{ flex: 1 }}>
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps="handled"
        // The buttons stand between the keyboard and the field, and cover the
        // bottom of the page by their height less the safe area they drop.
        bottomOffset={footer ? footerHeight - lift + GAP : GAP}
        extraKeyboardSpace={footer ? -lift : 0}
      >
        {children}
      </KeyboardAwareScrollView>
      {footer ? (
        <KeyboardStickyView offset={{ opened: lift }}>
          <View className="bg-surface" style={{ paddingBottom: bottom }} onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}>
            {footer}
          </View>
        </KeyboardStickyView>
      ) : null}
    </View>
  );
}

/**
 * A page that scrolls under a footer floating over its bottom (the decision in focus and its
 * buttons, a tray's piece). The footer rides on the keyboard; the page leaves
 * room for it at its end, and a field typed in scrolls into sight above it. `refreshControl` is the
 * page's pull from its top: the deck's swipe down to pass to the next card. `shrunk`: the footer has
 * its buttons folded for a while, to read or to write, and the page keeps the room it left for it whole, so nothing moves.
 */
export function KeyboardFloat({
  children,
  footer,
  refreshControl,
  onScroll,
  shrunk,
  onRoom,
  scrollRef,
}: {
  children: ReactNode;
  footer: ReactNode;
  refreshControl?: ReactElement<RefreshControlProps>;
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  shrunk?: boolean;
  /** The height the page shows in, and how much of its bottom the footer covers. */
  onRoom?: (room: Room) => void;
  /** To scroll the page from a button in it. */
  scrollRef?: RefObject<Scroller | null>;
}) {
  const insets = useSafeAreaInsets();
  const c = usePalette();
  const [footerHeight, setFooterHeight] = useState(0);
  // As it is now: writing, it can be taller than it was at rest, and the page's end still has to clear it.
  const [now, setNow] = useState(0);
  const covered = Math.max(footerHeight, now);
  const [height, setHeight] = useState(0);
  // Said once per measure, never per render: who hears it draws again with it, and would hear it again without end.
  const said = useRef(onRoom);
  said.current = onRoom;
  useEffect(() => {
    if (height && footerHeight) said.current?.({ height, footer: footerHeight });
  }, [height, footerHeight]);
  const measured = (e: LayoutChangeEvent) => {
    setNow(e.nativeEvent.layout.height);
    if (!shrunk) setFooterHeight(e.nativeEvent.layout.height);
  };
  const bottom = Math.max(insets.bottom, GAP);
  const lift = bottom - GAP;
  return (
    <View style={{ flex: 1 }}>
      <KeyboardAwareScrollView
        ref={(page) => {
          if (scrollRef) scrollRef.current = page;
        }}
        testID="focus-scroll"
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        keyboardShouldPersistTaps="handled"
        bottomOffset={covered - lift + GAP}
        extraKeyboardSpace={-lift}
        contentContainerStyle={{ paddingBottom: covered }}
        refreshControl={refreshControl}
        onScroll={onScroll}
        directionalLockEnabled
      >
        {children}
      </KeyboardAwareScrollView>
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
        <KeyboardStickyView offset={{ opened: lift }}>
          <View testID="focus-footer" pointerEvents="box-none" onLayout={measured}>
            <Fade />
            <View pointerEvents="box-none" style={{ paddingBottom: bottom, backgroundColor: c.surface }}>
              {footer}
            </View>
          </View>
        </KeyboardStickyView>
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
