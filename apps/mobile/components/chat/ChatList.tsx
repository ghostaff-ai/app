import type { ChatMessage } from '@ghostaff/shared';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Platform, Pressable, Text, View } from 'react-native';
import type { Ticks } from '@/components/chat/Bubble';
import { DAY_PILL_MS, DayPill, FloatingDay, type FloatingDayHandle } from '@/components/chat/FloatingDay';
import { CaretDoubleDown, Icon } from '@/components/icons';
import { audioChain, audioTracks, type ChatRow, chatRows, dayOfRow, isSending } from '@/lib/chat';
import { followAudios } from '@/lib/playback';
import { usePalette } from '@/lib/theme';

// A chat's list, as in WhatsApp (docs/plans/ongoing/chat-like-whatsapp.md),
// for General and every chat with an agent: a pill where each day starts,
// «N mensajes sin leer» where the person left off, the messages in runs, and,
// when they have scrolled up, a round button down to the newest with how many
// arrived meanwhile. Another screen opened over it (Archivos) and closed, it is
// where the person left it: at the newest, or where they were reading back.
// While the person scrolls, the day of the topmost message floats at the top,
// and fades a moment after they stop. It says which audio follows which, so
// voice notes play one after another (followAudios).

/** Further than this from the bottom, the person is reading back. */
const AWAY = 160;
/** Closer to the end than this, the person was at the end, and is put back there rather than where they were. */
const AT_END = 8;
/** Reading back, the messages before the oldest loaded are asked for this many screens before the person gets to it. */
const AHEAD = 4;
/** Reading back, what is opened on screen (a transcript) grows down from where it is. Left to itself, a list that follows its end holds the last row instead and pushes what the person touched up. */
const KEEP_FIRST = { data: true, size: true, anchor: 'start' } as const;
export type RenderMessage = (row: Extract<ChatRow, { kind: 'message' }>, ticks: Ticks | null) => ReactNode;

export function ChatList({
  messages,
  me,
  openedAt,
  readByAll,
  renderMessage,
  jumpRef,
  startAt,
  onStarted,
  onReachStart,
  bottomInset = 0,
}: {
  messages: ChatMessage[];
  me?: string;
  /** The person's read mark when the chat opened; undefined while unknown. */
  openedAt: string | null | undefined;
  /** Up to when everyone else has read it (readByAllUntil). */
  readByAll: string | null;
  /** Draws a message. Every row it has drawn is drawn again when this changes: keep it with useCallback, with all the rows depend on in its list. */
  renderMessage: RenderMessage;
  /** Filled with a way to go to a message (a quote, the pinned one), which then flashes; false when it isn't loaded. */
  jumpRef?: { current: ((messageId: string) => boolean) | null };
  /** A message to go to once it is among the rows: a card's «Ver en el chat» (card-screen.md, PR 4), or one found in the search. */
  startAt?: string;
  /** It has gone to `startAt`. */
  onStarted?: () => void;
  /** The person is scrolling up to the oldest message loaded: load the ones before. */
  onReachStart?: () => void;
  /** How much of the list's end is covered by what floats over it (ChatDock): the newest message stays above it. */
  bottomInset?: number;
}) {
  const c = usePalette();
  const list = useRef<LegendListRef>(null);
  const rows = useMemo(() => chatRows(messages, { me, readAt: openedAt }), [messages, me, openedAt]);
  const [away, setAway] = useState(false);
  // The composer grew (a second line, a reply above it) or shrank: at the newest, stay at the newest.
  const awayNow = useRef(away);
  awayNow.current = away;
  const lastInset = useRef(bottomInset);
  useEffect(() => {
    if (lastInset.current === bottomInset) return;
    lastInset.current = bottomInset;
    if (!awayNow.current) void list.current?.scrollToEnd({ animated: false });
  }, [bottomInset]);
  const [flash, setFlash] = useState<string | null>(null);
  const jumpTo = (id: string) => {
    const index = rows.findIndex((r) => r.key === id);
    if (index < 0) return false;
    void list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.4 });
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1400);
    return true;
  };
  if (jumpRef) jumpRef.current = jumpTo;
  // Once, when its row is there and the list has drawn it; rows that change meanwhile put it off, never lose it.
  const startedAt = useRef<string | null>(null);
  useEffect(() => {
    if (!startAt || startedAt.current === startAt || !rows.some((r) => r.key === startAt)) return;
    const t = setTimeout(() => {
      startedAt.current = startAt;
      jumpTo(startAt);
      onStarted?.();
    }, 300);
    return () => clearTimeout(t);
    // jumpTo and onStarted are this render's, over these rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAt, rows]);
  // Which audio follows which, kept by the player for when the chat is left (lib/playback.ts).
  useEffect(() => followAudios(audioChain(messages), audioTracks(messages)), [messages]);

  // The floating day (FloatingDay), driven through its ref so the list doesn't render again as the
  // person scrolls. A scroll counts as theirs within DAY_PILL_MS of their finger, wheel or pointer on the
  // list; the list's own moves (opening at the newest, following a reply as it streams, a jump to a
  // quote) don't show it.
  const day = useRef<FloatingDayHandle>(null);
  const touchedAt = useRef(-Infinity);
  const touched = () => {
    touchedAt.current = Date.now();
  };
  const rowsNow = useRef(rows);
  rowsNow.current = rows;
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: Array<{ index: number | null; isViewable: boolean }> }) => {
    const top = Math.min(...viewableItems.filter((v) => v.isViewable && v.index !== null).map((v) => v.index as number));
    if (!Number.isFinite(top)) return;
    // With a day's own pill at the top, a second one floating over it says nothing more.
    day.current?.top(rowsNow.current[top]?.kind === 'day' ? null : dayOfRow(rowsNow.current, top));
  }).current;
  // The web's list is a plain scrolling element, with no drag to tell its own moves from the person's.
  const webInput = Platform.OS === 'web' ? { onWheel: touched, onPointerDown: touched, onTouchStart: touched, onTouchMove: touched } : {};
  // A new array on every render would make the list drop every row it has drawn.
  const listExtra = useMemo(() => [renderMessage, me, readByAll, flash], [renderMessage, me, readByAll, flash]);

  const [missed, setMissed] = useState(0);
  const newest = useRef(messages.at(-1)?.id);

  // While reading back, count what arrives; at the bottom, nothing is missed.
  useEffect(() => {
    // What came after the last one seen: neither older messages loaded on the way up nor an import is missed.
    const last = messages.findIndex((m) => m.id === newest.current);
    const added = last < 0 ? 0 : messages.slice(last + 1).filter((m) => !m.importKey).length;
    newest.current = messages.at(-1)?.id;
    if (away && added > 0) setMissed((n) => n + added);
    if (!away) setMissed(0);
  }, [messages, away]);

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

  /** The oldest message there was when the ones before it were asked for ahead of time: once for each. */
  const askedBefore = useRef<string | null>(null);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // Hidden, what the list reports isn't where the person is.
    if (!focused.current) return;
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const below = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    const isAway = below > AWAY;
    left.current = { atEnd: below <= AT_END, offset: contentOffset.y, anchor: list.current?.anchorVisibleContent({ hold: false }) };
    setAway(isAway);
    if (Date.now() - touchedAt.current >= DAY_PILL_MS) return;
    day.current?.scrolled();
    const oldest = messages[0]?.id ?? null;
    if (!isAway || !onReachStart || askedBefore.current === oldest || contentOffset.y > AHEAD * layoutMeasurement.height) return;
    askedBefore.current = oldest;
    onReachStart();
  };

  const ticksOf = (m: ChatMessage): Ticks | null => {
    if (m.authorKind !== 'person' || m.authorUserId !== me) return null;
    if (isSending(m)) return m.state === 'failed' ? 'failed' : 'sending';
    // Nobody else reads this chat (an agent's, with you alone): sent is all there is.
    if (readByAll === null) return 'sent';
    return Date.parse(readByAll) >= Date.parse(m.createdAt) ? 'read' : 'sent';
  };

  return (
    <View testID="floating-day-area" className="flex-1" {...webInput}>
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
        estimatedItemSize={115}
        extraData={listExtra}
        alignItemsAtEnd
        initialScrollAtEnd
        maintainScrollAtEnd
        maintainVisibleContentPosition={KEEP_FIRST}
        onScroll={onScroll}
        onStartReached={onReachStart}
        onScrollBeginDrag={() => {
          dragged.current = true;
          touched();
        }}
        onScrollEndDrag={touched}
        onMomentumScrollBegin={touched}
        onViewableItemsChanged={onViewableItemsChanged}
        scrollEventThrottle={64}
        // The web's list is a plain element that would print these as attributes.
        {...(Platform.OS === 'web' ? {} : { keyboardDismissMode: 'interactive' as const, keyboardShouldPersistTaps: 'handled' as const })}
        contentContainerStyle={{ paddingBottom: 12 + bottomInset, paddingTop: 8 }}
        style={{ flex: 1 }}
      />
      <FloatingDay ref={day} />
      {away ? (
        <Pressable
          testID="scroll-to-newest"
          accessibilityRole="button"
          accessibilityLabel={missed > 0 ? `Ir al final, ${missed} nuevos` : 'Ir al final'}
          onPress={() => {
            void list.current?.scrollToEnd({ animated: true });
            setMissed(0);
          }}
          style={{ bottom: 12 + bottomInset }}
          className="absolute right-3 h-10 w-10 items-center justify-center rounded-full border border-line bg-card active:opacity-70"
        >
          <Icon icon={CaretDoubleDown} size={18} color={c.ink} weight="bold" />
          {missed > 0 ? (
            <View className="absolute -top-1.5 -right-1 min-w-5 items-center rounded-full bg-chat-accent px-1">
              <Text className="text-caption font-semibold" style={{ color: c.onChatAccent }}>{missed}</Text>
            </View>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
}
