import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '@/lib/motion';
import { useWaitTiming } from '@/lib/waits';

// What a screen draws while it has nothing yet to show (app-speed.md, step 7), in place of a spinner in the middle:
// the shapes of what is coming, where it will be, so nothing jumps when it arrives. Most waits are over before a
// person would notice (under 300 ms), so the shapes wait that long too; then they come up softly and breathe, or
// stay still with reduced motion. A screen reader hears «Cargando» once, and never the shapes.

/** Until here a wait goes unmarked: shapes that flash say «slow» of something that wasn't. */
export const QUIET_MS = 300;
const FADE_MS = 200;
const BREATH_MS = 1000;
/** How faint a breath gets. */
const FAINT = 0.55;

/** How many are on show: one that takes over from another, as a chat's second wait does, goes on without a gap. */
let onShow = 0;

/** Holds the shapes of one wait, and times it as `Loading` does. */
export function Skeleton({ children, className, style, testID = 'skeleton' }: { children: ReactNode; className?: string; style?: ViewStyle; testID?: string }) {
  useWaitTiming();
  const reduced = useReducedMotion();
  const [follows] = useState(() => onShow > 0);
  const [shown, setShown] = useState(follows);
  const opacity = useRef(new Animated.Value(follows ? 1 : 0)).current;

  useEffect(() => {
    if (shown) return;
    const wait = setTimeout(() => setShown(true), QUIET_MS);
    return () => clearTimeout(wait);
  }, [shown]);

  useEffect(() => {
    if (!shown) return;
    onShow++;
    // The rest hear it from the live region below, which iOS doesn't have.
    if (Platform.OS === 'ios' && !follows) AccessibilityInfo.announceForAccessibility('Cargando');
    return () => {
      onShow--;
    };
  }, [shown, follows]);

  useEffect(() => {
    if (!shown) return;
    if (reduced) {
      opacity.setValue(1);
      return;
    }
    const to = (toValue: number, duration: number) =>
      Animated.timing(opacity, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' });
    // Not back to its first value each time round: that is 0, and the shapes would blink out.
    const breath = Animated.loop(Animated.sequence([to(FAINT, BREATH_MS), to(1, BREATH_MS)]), { iterations: -1, resetBeforeIteration: false });
    const arrive = to(1, FADE_MS);
    arrive.start(({ finished }) => finished && breath.start());
    return () => {
      arrive.stop();
      breath.stop();
    };
  }, [shown, reduced, opacity]);

  return (
    <View testID={testID} className={className} style={style}>
      <View role="status" accessibilityLiveRegion="polite" className="absolute h-px w-px overflow-hidden">
        <Text style={{ color: 'transparent' }}>{shown ? 'Cargando' : ''}</Text>
      </View>
      <Animated.View
        testID={`${testID}-shapes`}
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={{ opacity, flexGrow: 1 }}
      >
        {children}
      </Animated.View>
    </View>
  );
}

/** One shape: a line of text, a face, a button. */
function Bone({ className, style }: { className: string; style?: ViewStyle }) {
  return <View className={`bg-sunk ${className}`} style={style} />;
}

/** A line of text: the bar is thinner than the line, so rows are as tall as the real ones. */
function Line({ height, bar, width }: { height: number; bar: number; width: ViewStyle['width'] }) {
  return (
    <View className="justify-center" style={{ height }}>
      <Bone className="rounded-full" style={{ height: bar, width }} />
    </View>
  );
}

/** Decisiones with nothing in focus: the shape of `EmptyState`, which is what a wait there most often ends in. */
export function EmptyShapes() {
  return (
    <Skeleton>
      <View className="items-center px-4 py-10">
        <Bone className="mb-4 h-14 w-14 rounded-full" />
        <Line height={24} bar={14} width={150} />
        <View className="mt-1.5 items-center">
          <Line height={22} bar={11} width={260} />
          <Line height={22} bar={11} width={120} />
        </View>
        {/* The room of its button, which is only words. */}
        <View className="mt-6 h-[52px]" />
      </View>
    </Skeleton>
  );
}

/** The rows of a list that are on their way, inside its `ListSection`: a name and a line under it. */
export function RowShapes() {
  return (
    <Skeleton>
      {[0, 1].map((i) => (
        <View key={i} className="px-4 py-3">
          <Line height={24} bar={14} width={i ? '30%' : '40%'} />
          <Line height={20} bar={10} width="55%" />
        </View>
      ))}
    </Skeleton>
  );
}

/** Equipo: General, the filters and an agent per card, as the board lays them out; `cell` is a card's place in the desktop's grid. */
export function TeamShapes({ desktop, cell }: { desktop: boolean; cell?: ViewStyle }) {
  const row = desktop ? { width: '100%' as const, padding: 6 } : undefined;
  return (
    <Skeleton>
      <View className={desktop ? 'mt-3 flex-row flex-wrap' : 'mt-4 gap-3'} style={desktop ? { marginHorizontal: -6 } : undefined}>
        <View style={cell}>
          <View className="flex-row items-center rounded-3xl bg-card px-4 py-3.5">
            <Bone className="h-11 w-11 rounded-full" />
            <View className="ml-3 flex-1">
              <Line height={24} bar={14} width={84} />
              <Line height={18} bar={10} width="70%" />
            </View>
          </View>
        </View>
        <View style={row}>
          <View className="flex-row items-center gap-2">
            <Bone className="h-11 grow rounded-full" />
            <Bone className="h-11 grow rounded-full" />
            <Bone className="h-11 grow rounded-full" />
            <Bone className="h-11 w-11 rounded-full" />
          </View>
        </View>
        {(desktop ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3]).map((i) => (
          <View key={i} style={cell}>
            <View className="flex-row gap-3 rounded-3xl bg-card p-4">
              <Bone className="h-14 w-14 rounded-2xl" />
              <View className="flex-1 justify-center">
                <Line height={24} bar={14} width={i % 2 ? '45%' : '35%'} />
                <View className="mt-1">
                  <Line height={21} bar={11} width="95%" />
                  <Line height={21} bar={11} width={i % 2 ? '50%' : '65%'} />
                </View>
              </View>
            </View>
          </View>
        ))}
      </View>
    </Skeleton>
  );
}

/** Who wrote each bubble, how wide it is and how many lines: a chat's end, the newest at the bottom. */
const BUBBLES = [
  { mine: false, width: '72%', lines: 3 },
  { mine: true, width: '46%', lines: 1 },
  { mine: false, width: '64%', lines: 2 },
  { mine: true, width: '58%', lines: 2 },
  { mine: false, width: '70%', lines: 3 },
] as const;

/** A chat's messages, from the bottom up as it opens; `composer` when the box to write in isn't there yet either. */
export function ChatShapes({ composer }: { composer?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <Skeleton className="flex-1 overflow-hidden">
      <View className="flex-1 justify-end pb-3">
        {BUBBLES.map((b, i) => (
          <View key={i} className={`mt-2 flex-row px-3 ${b.mine ? 'justify-end' : 'justify-start'}`}>
            {b.mine ? null : <View className="mr-1 h-[30px] w-[30px] rounded-full bg-theirs" />}
            <View
              className={`rounded-[18px] ${b.mine ? 'rounded-tr-[4px] bg-mine' : 'rounded-tl-[4px] bg-theirs'}`}
              style={{ width: b.width, maxWidth: 420, height: 34 + (b.lines - 1) * 22 }}
            />
          </View>
        ))}
      </View>
      {composer ? (
        <View className="flex-row gap-2 px-2 pt-2" style={{ paddingBottom: Math.max(12, insets.bottom + 8) }}>
          <View className="h-[52px] flex-1 rounded-[26px] bg-theirs" />
          <View className="h-[52px] w-[52px] rounded-full bg-theirs" />
        </View>
      ) : null}
    </Skeleton>
  );
}
