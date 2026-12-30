import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Decision } from '@ghostaff/shared';
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  type AccessibilityActionEvent,
  Animated,
  Easing,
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
import { useCardPalette } from '@/components/decision/look';
import { CARD_GHOST, CardGhost } from '@/components/ghost/CardGhost';
import { answeredLabel, canSwipe, type Choice, SWIPE_DISTANCE, swipeRight } from '@/lib/deck';
import { newTouch, onMedia } from '@/lib/mediaTouch';
import { selection, tap } from '@/lib/haptics';
import type { AnswerWords, DeckMove } from '@/lib/hooks/useDecisions';
import { askerOf, type GhostLook } from '@/lib/team';
import { PALETTES, useScheme } from '@/lib/theme';
import { useReducedMotion } from '@/lib/motion';

// The decision deck (empresa-equipo-decision.md, decisions 6–9; it replaces three-tabs.md decision 7's
// stacked card and card-screen.md decision 3's «Ver detalles»): the top card in focus, whole, in the
// colour of what it asks (decision-card-colours.md), the next one's colour behind it as it goes. Swipe right takes the pick, left leaves it for tomorrow at 8:00 (never
// «no»: a swipe reads as throwing away), and a pull down from the top of the scroll passes it to the end
// of today's queue. A rule, a high-stakes card, an agent's action and a photo's proposal can't be swiped
// sideways (lib/deck.ts, canSwipe); every card can be passed. «Deshacer» after each move.
//
// The signature motion (app-design.md, decision 26): an answered card, by a button or a swipe, folds
// into its agent's ghost, whose eyes turn happy, with a light haptic; then the next card. A card put
// aside or passed flies off the way it was sent. Reduced motion skips both: only the haptic.

/** How long the card takes to fold, the eyes to smile, the ghost to stay smiling and then go: under 0.8 s in all. */
const FOLD_MS = 240;
const SMILE_MS = 140;
const HOLD_MS = 220;
const FADE_MS = 160;
/** How small the card gets before it is gone into its ghost. */
const FOLDED_SCALE = 0.2;

type Box = { x: number; y: number; w: number; h: number };
type ViewNode = ComponentRef<typeof View>;
/** A view's box on the screen, or null when it can't say (gone, or a test renderer that never answers). */
function windowBox(v: ViewNode | null): Promise<Box | null> {
  return new Promise((resolve) => {
    if (!v?.measureInWindow) return resolve(null);
    const late = setTimeout(() => resolve(null), 100);
    v.measureInWindow((x, y, w, h) => {
      clearTimeout(late);
      resolve({ x, y, w, h });
    });
  });
}

const native = Platform.OS !== 'web';
/**
 * On the web the gestures are for a touch screen only: with a mouse, a drag across the text is a
 * selection, never an answer, and the buttons are there.
 */
const touchWeb = !native && typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const gestures = native || touchWeb;
/** Once the person has used a gesture the hint under the buttons goes, on this phone. */
const LEARNED = 'ghostaff.deckGestures';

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
  asked,
  onMove,
  toast,
  error,
  top,
  right,
  onClose,
}: {
  cards: Decision[];
  /** The cards the person wrote to their agent about. */
  asked?: ReadonlySet<string>;
  onMove: (d: Decision, kind: DeckMove['kind'], option?: string, words?: AnswerWords) => void;
  /** «Deshacer» after a move, over the answers. */
  toast?: ReactNode;
  error?: string | null;
  top: number;
  /** At the end of the top row: the space's logo. */
  right?: ReactNode;
  onClose: () => void;
}) {
  const card = cards[0];
  const reduced = useReducedMotion();
  const scheme = useScheme();
  const paletteOf = useCardPalette();
  const [learned, learn] = useGesturesLearned();
  const pan = useRef(new Animated.ValueXY()).current;
  // The fold: 0 the card whole, 1 gone into its ghost; the ghost it folds into, shown over the deck; its eyes.
  const fold = useRef(new Animated.Value(0)).current;
  const ghostShown = useRef(new Animated.Value(0)).current;
  const happy = useRef(new Animated.Value(0)).current;
  const [folding, setFolding] = useState<{ look: GhostLook; x: number; y: number; done: () => void } | null>(null);
  const cardRef = useRef<ViewNode>(null);
  const ghostRef = useRef<ViewNode>(null);
  const size = useRef({ w: 0, h: 0 });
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
    fold.setValue(0);
    busy.current = false;
    atTop.current = true;
    composing.current = false;
  }, [card?.id, pan, fold]);

  // Folds the answered card into its ghost, smiles, then hands the move on and lets the ghost go. The
  // move goes on even if the fold is cut short (the cards reloaded under it): an answer is never lost.
  useEffect(() => {
    if (!folding) return;
    happy.setValue(0);
    const timing = (v: Animated.Value | Animated.ValueXY, toValue: number | { x: number; y: number }, duration: number, easing = Easing.inOut(Easing.cubic)) =>
      Animated.timing(v, { toValue, duration, easing, useNativeDriver: native });
    Animated.parallel([timing(fold, 1, FOLD_MS), timing(pan, { x: 0, y: 0 }, FOLD_MS), timing(ghostShown, 1, FOLD_MS)]).start(() => {
      tap();
      Animated.sequence([timing(happy, 1, SMILE_MS, Easing.out(Easing.quad)), Animated.delay(HOLD_MS)]).start(() => {
        folding.done();
        // Unless another answer took the ghost over meanwhile.
        timing(ghostShown, 0, FADE_MS).start(({ finished }) => finished && setFolding(null));
      });
    });
  }, [folding, fold, pan, ghostShown, happy]);

  const go = (kind: DeckMove['kind'], option?: string, words?: AnswerWords) => {
    const d = topRef.current;
    if (!d || busy.current) return;
    if (kind === 'next' && countRef.current < 2) return;
    busy.current = true;
    const answer = kind === 'ok' || kind === 'no' || kind === 'nota';
    const moved = () => onMove(d, kind, option, words);
    if (answer && reduced) {
      tap();
      return moved();
    }
    if (answer) {
      // Where the ghost is now, in the card (the scroll may have taken it up): what the card folds into.
      void Promise.all([windowBox(ghostRef.current), windowBox(cardRef.current)]).then(([g, c]) => {
        const { w } = size.current;
        const x = g && c ? g.x - c.x + g.w / 2 : w / 2;
        const y = g && c ? g.y - c.y + g.h / 2 : top + 44 + CARD_GHOST / 2;
        setFolding({ look: askerOf(d), x, y: Math.max(y, top + CARD_GHOST / 2), done: moved });
      });
      return;
    }
    selection();
    if (reduced) return moved();
    const to = kind === 'later' ? { x: -500, y: 40 } : { x: 0, y: 900 };
    Animated.timing(pan, { toValue: to, duration: 220, useNativeDriver: native }).start(moved);
  };
  const goRef = useRef(go);
  goRef.current = go;

  const responder = useMemo(() => {
    const back = () => Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: native }).start();
    let axis: 'x' | 'y' = 'x';
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: newTouch,
      // Taken from the scroll only for a clear sideways drag, or (on the web) a clear pull down from its top.
      onMoveShouldSetPanResponderCapture: (_, g) => {
        const d = topRef.current;
        if (!d || busy.current || composing.current || !gestures || onMedia()) return false;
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
  const palette = paletteOf(card);
  const next = cards[1];
  const behind = next ? paletteOf(next) : PALETTES[scheme];
  // On the move its corners round, so it reads as a card over the next one's colour.
  const corner = pan.x.interpolate({ inputRange: [-SWIPE_DISTANCE, 0, SWIPE_DISTANCE], outputRange: [36, 0, 36], extrapolate: 'clamp' });
  const rotate = pan.x.interpolate({ inputRange: [-300, 0, 300], outputRange: ['-6deg', '0deg', '6deg'] });
  const okHint = pan.x.interpolate({ inputRange: [0, SWIPE_DISTANCE], outputRange: [0, 1], extrapolate: 'clamp' });
  const laterHint = pan.x.interpolate({ inputRange: [-SWIPE_DISTANCE, 0], outputRange: [1, 0], extrapolate: 'clamp' });
  // Scaled about the ghost's centre: moved toward it by as much as it shrinks.
  const shrink = 1 - FOLDED_SCALE;
  const toGhost = folding ? { x: (folding.x - size.current.w / 2) * shrink, y: (folding.y - size.current.h / 2) * shrink } : { x: 0, y: 0 };
  const foldStyle = {
    borderRadius: fold.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 60, 120] }),
    opacity: fold.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0.7, 0] }),
    transform: [
      { translateX: fold.interpolate({ inputRange: [0, 1], outputRange: [0, toGhost.x] }) },
      { translateY: fold.interpolate({ inputRange: [0, 1], outputRange: [0, toGhost.y] }) },
      { scale: fold.interpolate({ inputRange: [0, 1], outputRange: [1, FOLDED_SCALE] }) },
    ],
  };
  const hint = learned || !gestures
    ? null
    : [swipes ? `Desliza a la derecha para «${swipeRight(card)?.label}», a la izquierda para mañana` : null, more ? 'Baja para pasar a la siguiente' : null]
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
        tintColor={palette.muted}
        colors={[palette.ink]}
        progressBackgroundColor={palette.card}
        title="Suelta para pasar a la siguiente"
        titleColor={palette.muted}
      />
    ) : undefined;

  // What the gestures do, for whoever can't make them: a screen reader's actions.
  const actions = [
    { name: 'later', label: 'Más tarde' },
    ...(more ? [{ name: 'next', label: 'Pasar a la siguiente' }] : []),
  ];
  const onAction = (e: AccessibilityActionEvent) => goRef.current(e.nativeEvent.actionName === 'next' ? 'next' : 'later');

  return (
    <FocusTheme palette={behind}>
      <Animated.View
        key={card.id}
        testID="deck-card"
        {...responder.panHandlers}
        onLayout={(e) => {
          size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
        }}
        style={[{ flex: 1, overflow: 'hidden' }, foldStyle]}
      >
        <Animated.View ref={cardRef} style={{ flex: 1, overflow: 'hidden', borderRadius: corner, transform: [{ translateX: pan.x }, { translateY: pan.y }, { rotate }] }}>
          <FocusCard
            card={card}
            asked={!!asked?.has(card.id)}
            top={top}
            right={right}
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
            ghostRef={ghostRef}
          />
          <Animated.View pointerEvents="none" style={{ position: 'absolute', top: top + 2, left: 56, maxWidth: '70%', opacity: okHint, backgroundColor: palette.accent }} className="rounded-full px-4 py-2">
            <Text numberOfLines={1} className="text-[15px] font-semibold" style={{ color: palette.onAccent }}>
              {swipeRight(card)?.label}
            </Text>
          </Animated.View>
          <Animated.View pointerEvents="none" style={{ position: 'absolute', top: top + 2, right: 20, opacity: laterHint, backgroundColor: palette.card }} className="rounded-full px-4 py-2">
            <Text className="text-[15px] font-semibold" style={{ color: palette.ink }}>
              Mañana a las 8:00
            </Text>
          </Animated.View>
        </Animated.View>
      </Animated.View>
      {folding ? (
        <Animated.View
          testID="folding-ghost"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', left: folding.x - CARD_GHOST / 2, top: folding.y - CARD_GHOST / 2, opacity: ghostShown }}
        >
          <CardGhost ghost={folding.look.ghost} appearance={folding.look.appearance} happy={happy} />
        </Animated.View>
      ) : null}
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
    <View accessibilityLiveRegion="polite" className="flex-row items-center rounded-2xl bg-ink py-1 pl-4 pr-1">
      <Text className="flex-1 text-[15px] text-surface" numberOfLines={1}>
        {what}
      </Text>
      {final ? (
        <View className="min-h-11" />
      ) : (
        <Pressable testID="deck-undo" accessibilityRole="button" onPress={onUndo} hitSlop={6} className="min-h-11 justify-center px-3 active:opacity-60">
          <Text className="text-[15px] font-semibold text-surface">Deshacer</Text>
        </Pressable>
      )}
    </View>
  );
}
