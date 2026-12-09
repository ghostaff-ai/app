import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Decision } from '@ghostaff/shared';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  type AccessibilityActionEvent,
  Animated,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native';
import { FocusCard } from '@/components/decision/FocusCard';
import { FocusTheme } from '@/components/FocusTheme';
import { answeredLabel, barOf, canSwipe, type Choice, SWIPE_DISTANCE, swipeRight } from '@/lib/deck';
import { selection, success } from '@/lib/haptics';
import type { AnswerWords, DeckMove } from '@/lib/hooks/useDecisions';
import { DARK } from '@/lib/theme';

// The decision deck (empresa-equipo-decision.md, decisions 6–9; it replaces three-tabs.md decision 7's
// stacked card and card-screen.md decision 3's «Ver detalles»): the top card in focus, whole, with the
// round buttons floating over it. Swipe right takes the pick, left leaves it for tomorrow at 8:00 (never
// «no»: a swipe reads as throwing away), and a pull down from the top of the scroll passes it to the end
// of today's queue. A rule, a high-stakes card, an agent's action and a photo's proposal can't be swiped
// sideways (lib/deck.ts, canSwipe); every card can be passed. «Deshacer» after each move.

const native = Platform.OS !== 'web';
/**
 * On the web the gestures are for a touch screen only: with a mouse, a drag across the text is a
 * selection, never an answer, and the buttons are there.
 */
const touchWeb = !native && typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const gestures = native || touchWeb;
/** Once the person has used a gesture the hint under the buttons goes, on this phone. */
const LEARNED = 'ghostaff.deckGestures';

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

function useGesturesLearned(): [boolean, () => void] {
  const [learned, setLearned] = useState(true);
  useEffect(() => {
    let alive = true;
    void AsyncStorage.getItem(LEARNED)
      .then((v) => alive && setLearned(v === 'yes'))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const learn = () => {
    setLearned(true);
    void AsyncStorage.setItem(LEARNED, 'yes').catch(() => {});
  };
  return [learned, learn];
}

export function DecisionDeck({
  cards,
  done = 0,
  asked,
  onMove,
  toast,
  error,
  top,
  onClose,
}: {
  cards: Decision[];
  /** How many cards left the deck this visit: the top one is «done + 1 de done + cards». */
  done?: number;
  /** The cards the person wrote to their agent about. */
  asked?: ReadonlySet<string>;
  onMove: (d: Decision, kind: DeckMove['kind'], option?: string, words?: AnswerWords) => void;
  /** «Deshacer» after a move: it takes the hint's place under the buttons. */
  toast?: ReactNode;
  error?: string | null;
  top: number;
  onClose: () => void;
}) {
  const card = cards[0];
  const reduced = useReducedMotion();
  const [learned, learn] = useGesturesLearned();
  const pan = useRef(new Animated.ValueXY()).current;
  const topRef = useRef(card);
  topRef.current = card;
  const countRef = useRef(cards.length);
  countRef.current = cards.length;
  const busy = useRef(false);
  // Where the scroll is: a pull down passes the card only from its top (the web's; a phone's pull is its RefreshControl).
  const atTop = useRef(true);
  // Words in the box (or the box open): no gesture, or they'd be lost; the buttons take them along.
  const composing = useRef(false);

  // A new top card starts in the middle.
  useEffect(() => {
    pan.setValue({ x: 0, y: 0 });
    busy.current = false;
    atTop.current = true;
    composing.current = false;
  }, [card?.id, pan]);

  const go = (kind: DeckMove['kind'], option?: string, words?: AnswerWords) => {
    const d = topRef.current;
    if (!d || busy.current) return;
    if (kind === 'next' && countRef.current < 2) return;
    busy.current = true;
    if (kind === 'ok' || kind === 'no') success();
    else selection();
    const moved = () => onMove(d, kind, option, words);
    if (reduced || kind === 'no') return moved();
    const to = kind === 'ok' ? { x: 500, y: 40 } : kind === 'later' ? { x: -500, y: 40 } : { x: 0, y: 900 };
    Animated.timing(pan, { toValue: to, duration: 220, useNativeDriver: native }).start(moved);
  };
  const goRef = useRef(go);
  goRef.current = go;

  const responder = useMemo(() => {
    const back = () => Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: native }).start();
    let axis: 'x' | 'y' = 'x';
    return PanResponder.create({
      // Taken from the scroll only for a clear sideways drag, or (on the web) a clear pull down from its top.
      onMoveShouldSetPanResponderCapture: (_, g) => {
        const d = topRef.current;
        if (!d || busy.current || composing.current || !gestures) return false;
        if (canSwipe(d) && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5) {
          axis = 'x';
          return true;
        }
        if (!native && atTop.current && countRef.current > 1 && g.dy > 12 && g.dy > Math.abs(g.dx) * 1.5) {
          axis = 'y';
          return true;
        }
        return false;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => (axis === 'x' ? pan.setValue({ x: g.dx, y: 0 }) : pan.setValue({ x: 0, y: Math.max(0, g.dy) })),
      onPanResponderRelease: (_, g) => {
        const right = topRef.current ? swipeRight(topRef.current) : null;
        if (axis === 'x' && g.dx > SWIPE_DISTANCE && right) goRef.current(right.answer, right.option);
        else if (axis === 'x' && g.dx < -SWIPE_DISTANCE) goRef.current('later');
        else if (axis === 'y' && g.dy > SWIPE_DISTANCE) goRef.current('next');
        else return back();
        learn();
      },
      onPanResponderTerminate: back,
    });
    // learn only writes a flag; the responder reads everything else through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pan]);

  if (!card) return null;
  const swipes = canSwipe(card);
  const more = cards.length > 1;
  const rotate = pan.x.interpolate({ inputRange: [-300, 0, 300], outputRange: ['-6deg', '0deg', '6deg'] });
  const okHint = pan.x.interpolate({ inputRange: [0, SWIPE_DISTANCE], outputRange: [0, 1], extrapolate: 'clamp' });
  const laterHint = pan.x.interpolate({ inputRange: [-SWIPE_DISTANCE, 0], outputRange: [1, 0], extrapolate: 'clamp' });
  const hint = learned || !gestures
    ? null
    : [swipes ? `Desliza a la derecha para «${barOf(card).right.label}», a la izquierda para mañana` : null, more ? 'Baja para pasar a la siguiente' : null]
        .filter(Boolean)
        .join(' · ') || null;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    atTop.current = e.nativeEvent.contentOffset.y <= 0;
  };
  // A phone's own pull from the top of the scroll: past its threshold, the card goes to the end of the queue.
  const pull =
    native && more ? (
      <RefreshControl
        refreshing={false}
        onRefresh={() => {
          learn();
          goRef.current('next');
        }}
        tintColor={DARK.muted}
        colors={[DARK.ink]}
        progressBackgroundColor={DARK.card}
        title="Suelta para pasar a la siguiente"
        titleColor={DARK.muted}
      />
    ) : undefined;

  // What the gestures do, for whoever can't make them: a screen reader's actions.
  const actions = [
    { name: 'later', label: 'Más tarde' },
    ...(more ? [{ name: 'next', label: 'Pasar a la siguiente' }] : []),
  ];
  const onAction = (e: AccessibilityActionEvent) => goRef.current(e.nativeEvent.actionName === 'next' ? 'next' : 'later');

  return (
    <FocusTheme>
      <Animated.View
        key={card.id}
        testID="deck-card"
        {...responder.panHandlers}
        style={{ flex: 1, transform: [{ translateX: pan.x }, { translateY: pan.y }, { rotate }] }}
      >
        <FocusCard
          card={card}
          position={{ i: done + 1, n: done + cards.length }}
          asked={!!asked?.has(card.id)}
          top={top}
          onClose={onClose}
          onLater={() => go('later')}
          onAnswer={async (c: Choice, words) => go(c.answer, c.option, words)}
          error={error}
          toast={toast}
          hint={hint}
          refreshControl={pull}
          onScroll={onScroll}
          onComposing={(on) => {
            composing.current = on;
          }}
          actions={actions}
          onAction={onAction}
        />
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: top + 56, left: 24, opacity: okHint }} className="rounded-full bg-accent px-3 py-1.5">
          <Text className="text-footnote font-semibold text-on-accent">{barOf(card).right.label}</Text>
        </Animated.View>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: top + 56, right: 24, opacity: laterHint }} className="rounded-full bg-sunk px-3 py-1.5">
          <Text className="text-footnote font-semibold text-ink">Más tarde</Text>
        </Animated.View>
      </Animated.View>
    </FocusTheme>
  );
}

/** After a move: what happened, and «Deshacer» for a few seconds. */
export function DeckToast({ move, onUndo, onClose }: { move: DeckMove; onUndo: () => void; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 6000);
    return () => clearTimeout(t);
  }, [move, onClose]);
  // An action approved or turned down has run: it cannot be undone.
  const final = (!!move.decision.action || !!move.decision.proposal) && move.kind !== 'later' && move.kind !== 'next';
  const what =
    move.kind === 'next'
      ? 'Al final de la cola'
      : move.kind === 'later'
        ? 'Para mañana'
        : move.decision.proposal
          ? move.kind === 'ok'
            ? 'Añadido a su foto'
            : 'Descartado: no lo volverá a proponer'
          : move.decision.action
            ? move.kind === 'ok'
              ? 'Aprobado: se está haciendo'
              : 'Rechazado'
            : `Respondida: ${answeredLabel(move.decision, { answer: move.kind, option: move.option })}`;
  return (
    <View accessibilityLiveRegion="polite" className="mt-3 flex-row items-center rounded-2xl bg-accent py-1 pl-4 pr-1">
      <Text className="flex-1 text-[15px] text-on-accent" numberOfLines={1}>
        {what}
      </Text>
      {final ? (
        <View className="min-h-11" />
      ) : (
        <Pressable testID="deck-undo" accessibilityRole="button" onPress={onUndo} hitSlop={6} className="min-h-11 justify-center px-3 active:opacity-60">
          <Text className="text-[15px] font-semibold text-on-accent">Deshacer</Text>
        </Pressable>
      )}
    </View>
  );
}
