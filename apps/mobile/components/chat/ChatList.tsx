import type { ChatMessage } from '@ghostaff/shared';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, type NativeScrollEvent, type NativeSyntheticEvent, Platform, Pressable, Text, View } from 'react-native';
import type { Ticks } from '@/components/chat/Bubble';
import { CaretDoubleDown, Icon } from '@/components/icons';
import { audioChain, type ChatRow, chatRows, dayOfRow } from '@/lib/chat';
import { NextAudio } from '@/lib/playback';
import { usePalette } from '@/lib/theme';

// A chat's list, as in WhatsApp (docs/plans/ready/chat-like-whatsapp.md),
// for General and every chat with an agent: a pill where each day starts,
// «N mensajes sin leer» where the person left off, the messages in runs, and,
// when they have scrolled up, a round button down to the newest with how many
// arrived meanwhile. Another screen opened over it (Archivos) and closed, it is
// where the person left it: at the newest, or where they were reading back.
// While the person scrolls, the day of the topmost message floats at the top,
// and fades a moment after they stop. It says which audio follows which, so
// voice notes play one after another (NextAudio).

/** Further than this from the bottom, the person is reading back. */
const AWAY = 160;
/** The floating day stays this long after the scrolling stops. */
export const DAY_PILL_MS = 1500;

/** Whether the phone asks for less motion; the floating day then shows and hides without fading. */
function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

/** The day pill: between days in the list, and floating at the top while scrolling. */
function DayPill({ label }: { label: string }) {
  return (
    <View className="rounded-lg bg-chip px-3 py-1">
      <Text className="text-footnote font-semibold text-muted">{label}</Text>
    </View>
  );
}

export function ChatList({
  messages,
  me,
  openedAt,
  readByAll,
  renderMessage,
  extraData,
  jumpRef,
  startAt,
}: {
  messages: ChatMessage[];
  me?: string;
  /** The person's read mark when the chat opened; undefined while unknown. */
  openedAt: string | null | undefined;
  /** Up to when everyone else has read it (readByAllUntil). */
  readByAll: string | null;
  renderMessage: (row: Extract<ChatRow, { kind: 'message' }>, ticks: Ticks | null) => ReactNode;
  /** What the rows also depend on (the cards' state). */
  extraData?: unknown;
  /** Filled with a way to go to a message (a quote, the pinned one), which then flashes. */
  jumpRef?: { current: ((messageId: string) => void) | null };
  /** A message to go to once it is among the rows: a card's «Ver en el chat» (card-screen.md, PR 4). */
  startAt?: string;
}) {
  const c = usePalette();
  const list = useRef<LegendListRef>(null);
  const rows = useMemo(() => chatRows(messages, { me, readAt: openedAt }), [messages, me, openedAt]);
  const [away, setAway] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const jumpTo = (id: string) => {
    const index = rows.findIndex((r) => r.key === id);
    if (index < 0) return;
    void list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.4 });
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1400);
  };
  if (jumpRef) jumpRef.current = jumpTo;
  // Once, when its row is there and the list has drawn it; rows that change meanwhile put it off, never lose it.
  const startedAt = useRef<string | null>(null);
  useEffect(() => {
    if (!startAt || startedAt.current === startAt || !rows.some((r) => r.key === startAt)) return;
    const t = setTimeout(() => {
      startedAt.current = startAt;
      jumpTo(startAt);
    }, 300);
    return () => clearTimeout(t);
    // jumpTo is this render's, over these rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAt, rows]);
  const nextAudio = useMemo(() => audioChain(messages), [messages]);

  // The floating day: the day of the topmost row on screen, shown while the person scrolls. Only a
  // scroll they started counts on a phone (the list moves by itself to the newest, to a quote); the
  // web's list has no drag to tell them apart.
  const reduced = useReducedMotion();
  const [topDay, setTopDay] = useState<string | null>(null);
  const [dayShown, setDayShown] = useState(false);
  const dayFade = useRef(new Animated.Value(0)).current;
  const scrolling = useRef(Platform.OS === 'web');
  const hideDay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rowsNow = useRef(rows);
  rowsNow.current = rows;
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: Array<{ index: number | null; isViewable: boolean }> }) => {
    const top = Math.min(...viewableItems.filter((v) => v.isViewable && v.index !== null).map((v) => v.index as number));
    if (Number.isFinite(top)) setTopDay(dayOfRow(rowsNow.current, top));
  }).current;
  const showDay = () => {
    if (!scrolling.current) return;
    setDayShown(true);
    if (hideDay.current) clearTimeout(hideDay.current);
    hideDay.current = setTimeout(() => {
      setDayShown(false);
      if (Platform.OS !== 'web') scrolling.current = false;
    }, DAY_PILL_MS);
  };
  useEffect(() => {
    if (reduced) dayFade.setValue(dayShown ? 1 : 0);
    else Animated.timing(dayFade, { toValue: dayShown ? 1 : 0, duration: 200, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [dayShown, reduced, dayFade]);
  useEffect(() => () => {
    if (hideDay.current) clearTimeout(hideDay.current);
  }, []);

  const [missed, setMissed] = useState(0);
  const seen = useRef(messages.length);

  // While reading back, count what arrives; at the bottom, nothing is missed.
  useEffect(() => {
    const added = messages.length - seen.current;
    seen.current = messages.length;
    if (away && added > 0) setMissed((n) => n + added);
    if (!away) setMissed(0);
  }, [messages.length, away]);

  // Where the person was when another screen covered the chat (Archivos), to
  // put them back there. Hidden, the list still re-renders (read ticks, the
  // screen's own state) and on an iPhone it measures its rows again, which can
  // leave it higher up than they left it. Kept as the message at the top and how
  // far into it, not as pixels: rows not measured yet change the list's height.
  const focused = useRef(true);
  const left = useRef<{ atEnd: boolean; offset: number; anchor?: { key: string; offset: number } }>({ atEnd: true, offset: 0 });
  const dragged = useRef(false);
  useFocusEffect(
    useCallback(() => {
      // By now the screen may be hidden already: where it was comes from onScroll.
      const leave = () => {
        focused.current = false;
      };
      // The first time it is shown, the list starts at the newest by itself.
      if (focused.current) return leave;
      focused.current = true;
      dragged.current = false;
      // Taken now: the list may still move by itself once it is shown.
      const target = left.current;
      const back = () => {
        const l = list.current;
        if (dragged.current || !l) return;
        if (target.atEnd) void l.scrollToEnd({ animated: false });
        else if (target.anchor) void l.scrollToKey({ key: target.anchor.key, viewOffset: -target.anchor.offset, animated: false });
        else void l.scrollToOffset({ offset: target.offset, animated: false });
      };
      // Once it is drawn again, and once more after its rows have been measured.
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(back);
      });
      const later = setTimeout(back, 300);
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(later);
        leave();
      };
    }, []),
  );

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // Hidden, what the list reports isn't where the person is.
    if (!focused.current) return;
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const isAway = contentSize.height - (contentOffset.y + layoutMeasurement.height) > AWAY;
    left.current = { atEnd: !isAway, offset: contentOffset.y, anchor: list.current?.anchorVisibleContent({ hold: false }) };
    setAway(isAway);
    showDay();
  };

  const ticksOf = (m: ChatMessage): Ticks | null => {
    if (m.authorKind !== 'person' || m.authorUserId !== me) return null;
    // Nobody else reads this chat (an agent's, with you alone): sent is all there is.
    if (readByAll === null) return 'sent';
    return Date.parse(readByAll) >= Date.parse(m.createdAt) ? 'read' : 'sent';
  };

  return (
    <NextAudio.Provider value={nextAudio}>
      <View className="flex-1">
        <LegendList
          ref={list}
          data={rows}
          keyExtractor={(r) => r.key}
          renderItem={({ item }) =>
            item.kind === 'day' ? (
              <View className="my-2 items-center" accessibilityRole="header">
                <DayPill label={item.label} />
              </View>
            ) : item.kind === 'unread' ? (
              <View testID="unread-divider" className="my-2 items-center bg-chip py-1">
                <Text className="text-footnote font-medium text-muted">
                  {item.count === 1 ? '1 mensaje sin leer' : `${item.count} mensajes sin leer`}
                </Text>
              </View>
            ) : (
              <View className={item.key === flash ? 'bg-sunk' : ''}>{renderMessage(item, ticksOf(item.message))}</View>
            )
          }
          estimatedItemSize={64}
          extraData={[extraData, readByAll, flash]}
          alignItemsAtEnd
          initialScrollAtEnd
          maintainScrollAtEnd
          maintainVisibleContentPosition
          onScroll={onScroll}
          onScrollBeginDrag={() => {
            dragged.current = true;
            scrolling.current = true;
          }}
          onViewableItemsChanged={onViewableItemsChanged}
          scrollEventThrottle={64}
          // The web's list is a plain element that would print these as attributes.
          {...(Platform.OS === 'web' ? {} : { keyboardDismissMode: 'interactive' as const, keyboardShouldPersistTaps: 'handled' as const })}
          contentContainerStyle={{ paddingBottom: 12, paddingTop: 8 }}
          style={{ flex: 1 }}
        />
        {topDay ? (
          // Seen, not heard: the pills in the list say the same to a screen reader.
          <Animated.View
            testID="floating-day"
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="absolute left-0 right-0 top-2 items-center"
            style={{ opacity: dayFade, display: reduced && !dayShown ? 'none' : 'flex' }}
          >
            <DayPill label={topDay} />
          </Animated.View>
        ) : null}
        {away ? (
          <Pressable
            testID="scroll-to-newest"
            accessibilityRole="button"
            accessibilityLabel={missed > 0 ? `Ir al final, ${missed} nuevos` : 'Ir al final'}
            onPress={() => {
              void list.current?.scrollToEnd({ animated: true });
              setMissed(0);
            }}
            className="absolute bottom-3 right-3 h-10 w-10 items-center justify-center rounded-full border border-line bg-card active:opacity-70"
          >
            <Icon icon={CaretDoubleDown} size={18} color={c.ink} weight="bold" />
            {missed > 0 ? (
              <View className="absolute -top-1.5 -right-1 min-w-5 items-center rounded-full bg-chat-accent px-1">
                <Text className="text-[11px] font-semibold" style={{ color: c.onChatAccent }}>{missed}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
      </View>
    </NextAudio.Provider>
  );
}
