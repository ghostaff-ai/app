import type { Tray, TrayAction, TrayItem } from '@ghostaff/shared';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Linking, PanResponder, Platform, Pressable, Text, TextInput, type TextInputInstance, View } from 'react-native';
import { CardMediaView } from '@/components/card/CardMedia';
import { useCardMic } from '@/components/card/CardMic';
import { AnswerButton } from '@/components/decision/AnswerButton';
import { mediaHeight } from '@/components/decision/CardBody';
import { CardFace, FocusHeader } from '@/components/decision/CardFace';
import { trayLook } from '@/components/decision/look';
import { MoveToast } from '@/components/decision/MoveToast';
import { FocusTheme } from '@/components/FocusTheme';
import { ErrorText, Pill } from '@/components/ui';
import { SWIPE_DISTANCE } from '@/lib/deck';
import { selection, tap } from '@/lib/haptics';
import type { TrayMove } from '@/lib/hooks/useTrays';
import { KeyboardFloat } from '@/lib/keyboard';
import { newTouch, onMedia } from '@/lib/mediaTouch';
import type { Room } from '@/lib/room';
import { lookOf } from '@/lib/team';
import { cardPalette, usePalette, useScheme } from '@/lib/theme';
import { useReducedMotion } from '@/lib/motion';

// A tray's items one at a time (sede-and-trays.md, decision 3), moved as the decision deck moves a card
// (DecisionDeck) and drawn as one (decision-card-colours.md, decision 6): the same colour as an approval, the tray's name
// at the top, the item in one scroll, the tray's own buttons under it, one under another, the first its yes. Swipe right gives the first action, left the second;
// an optional note goes with the answer. An action that asks for words («Yo hubiera puesto…», `needsNote`)
// is never sent bare: a tap, a swipe or a key opens the note box instead, saying what to do, and the same
// action sends once there is a note. «Deshacer» while the agent doesn't have it. On a computer the keys 1,
// 2 and 3 give the actions in order, the arrows the first two, and Z undoes.

const native = Platform.OS !== 'web';
const touchWeb = !native && typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const gestures = native || touchWeb;

/** Whether a key press is someone typing (the note) or moving through a video, not a shortcut. */
const typing = (t: EventTarget | null) => {
  const el = t as { tagName?: string; isContentEditable?: boolean } | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'VIDEO' || !!el.isContentEditable);
};

export function TrayDeck({
  tray,
  items,
  done,
  onAnswer,
  onUndo,
  last,
  toast,
  error,
  top,
  onClose,
  keys,
}: {
  tray: Tray;
  /** The items still waiting on this screen; the top one is in focus. */
  items: TrayItem[];
  done: number;
  /** Gives the answer; false when the database refused it (the error is said). */
  onAnswer: (item: TrayItem, action: TrayAction, note?: string) => Promise<boolean>;
  /** «Deshacer» from the keyboard; the toast's button does the same. */
  onUndo: () => void;
  last: TrayMove | null;
  /** «Deshacer» after an answer: it takes the hint's place under the buttons. */
  toast?: ReactNode;
  error?: string | null;
  top: number;
  onClose: () => void;
  /** Whether the computer's keys answer: only while this screen is the one in front. */
  keys: boolean;
}) {
  const item = items[0];
  const reduced = useReducedMotion();
  const pan = useRef(new Animated.Value(0)).current;
  const [note, setNote] = useState('');
  const [writing, setWriting] = useState(false);
  // The action that asked for words and is waiting for them.
  const [asking, setAsking] = useState<TrayAction | null>(null);
  const noteBox = useRef<TextInputInstance>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Reading on: the buttons fold, as a decision's do.
  const [down, setDown] = useState(false);
  const [room, setRoom] = useState<Room | null>(null);
  // Three buttons on a small phone: folded for good, or they'd cover what they answer.
  const [tall, setTall] = useState(false);
  const measured = (r: Room) => {
    setRoom(r);
    if (r.footer > r.height * 0.6) setTall(true);
  };
  const busyRef = useRef(false);
  const topRef = useRef(item);
  topRef.current = item;
  const noteRef = useRef(note);
  noteRef.current = note;
  const composing = useRef(false);
  composing.current = writing || !!note.trim();
  const name = tray.agent?.name ?? 'Tu agente';
  const look = trayLook(tray);
  const palette = cardPalette(useScheme(), look.hue);
  const [yes, second] = tray.actions as [TrayAction, TrayAction, ...TrayAction[]];

  // A new top item starts in the middle, with no note.
  useEffect(() => {
    pan.setValue(0);
    busyRef.current = false;
    setBusy(null);
    setAsking(null);
    setDown(false);
  }, [item?.id, pan]);

  const go = (action: TrayAction) => {
    const it = topRef.current;
    if (!it || busyRef.current) return;
    // Words first: back to the middle, the box open and its cursor in it.
    if (action.needsNote && !noteRef.current.trim()) {
      Animated.spring(pan, { toValue: 0, useNativeDriver: native }).start();
      setAsking(action);
      setWriting(true);
      noteBox.current?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(action.id);
    // The note goes with this item and leaves the box at once: the next one starts with none.
    const words = noteRef.current.trim() || undefined;
    setNote('');
    setWriting(false);
    setAsking(null);
    const send = () =>
      void onAnswer(it, action, words).then((ok) => {
        if (ok) return;
        // Refused: the note comes back to the box, unless something new was written there meanwhile.
        if (words) {
          setNote((n) => n || words);
          setWriting(true);
        }
        pan.setValue(0);
        busyRef.current = false;
        setBusy(null);
      });
    tap();
    if (reduced) return send();
    const right = action.id === yes.id;
    Animated.timing(pan, { toValue: right ? 500 : -500, duration: 200, useNativeDriver: native }).start(send);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const undoRef = useRef(onUndo);
  undoRef.current = onUndo;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: newTouch,
        onMoveShouldSetPanResponderCapture: (_, g) => gestures && !onMedia() && !busyRef.current && !composing.current && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => pan.setValue(g.dx),
        onPanResponderRelease: (_, g) => {
          if (g.dx > SWIPE_DISTANCE) goRef.current(yes);
          else if (g.dx < -SWIPE_DISTANCE) goRef.current(second);
          else Animated.spring(pan, { toValue: 0, useNativeDriver: native }).start();
        },
        onPanResponderTerminate: () => Animated.spring(pan, { toValue: 0, useNativeDriver: native }).start(),
      }),
    [pan, yes, second],
  );

  // A computer's keys: 1, 2, 3 for the actions, → and ← for the first two, Z to undo.
  useEffect(() => {
    if (!keys || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const byKey: Record<string, TrayAction | undefined> = { '1': tray.actions[0], '2': tray.actions[1], '3': tray.actions[2], ArrowRight: yes, ArrowLeft: second };
      const action = byKey[e.key];
      if (action) {
        e.preventDefault();
        selection();
        goRef.current(action);
      } else if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        undoRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keys, tray.actions, yes, second]);

  const { mic, bar: micBar, live } = useCardMic({
    orgId: tray.orgId,
    open: writing,
    hasWords: !!note.trim(),
    palette,
    label: `Hablar a ${tray.agent?.name ?? 'el agente'}`,
    onTap: () => {
      setWriting((w) => !w);
      setAsking(null);
    },
    onText: (t) => {
      setNote((n) => (n.trim() ? `${n.trim()} ${t}` : t));
      setWriting(true);
    },
  });

  if (!item) return null;
  const rotate = pan.interpolate({ inputRange: [-300, 0, 300], outputRange: ['-6deg', '0deg', '6deg'] });
  const yesHint = pan.interpolate({ inputRange: [0, SWIPE_DISTANCE], outputRange: [0, 1], extrapolate: 'clamp' });
  const secondHint = pan.interpolate({ inputRange: [-SWIPE_DISTANCE, 0], outputRange: [1, 0], extrapolate: 'clamp' });
  const c = item.content;
  const hint = gestures
    ? `Desliza a la derecha para «${yes.label}», a la izquierda para «${second.label}»`
    : Platform.OS === 'web'
      ? `Teclas: ${tray.actions.map((a, i) => `${i + 1} ${a.label}`).join(' · ')} · Z deshace`
      : null;

  const noteField = (
    <TextInput
      ref={noteBox}
      testID="tray-note"
      value={note}
      onChangeText={setNote}
      placeholder={asking ? `Escribe tu nota y vuelve a tocar «${asking.label}»` : `Una nota para ${tray.agent?.name ?? 'el agente'}…`}
      placeholderTextColor={palette.muted}
      maxLength={2000}
      multiline
      autoFocus
      accessibilityLabel="Nota"
      style={live ? { display: 'none' } : undefined}
      className="max-h-32 min-h-[60px] rounded-[22px] bg-card px-4 py-[18px] text-base text-ink"
    />
  );
  const footer = (
    <View className="px-5" style={{ maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      {toast ? <View className="mb-2.5">{toast}</View> : null}
      {error ? (
        <View className="mb-2.5">
          <ErrorText>{error}</ErrorText>
        </View>
      ) : null}
      {writing ? (
        <View className="mb-3">
          {live ? null : micBar}
          <View className="flex-row items-end gap-2.5">
            <View className="flex-1">
              {/* While the mic records, its bar takes the note's place; the note stays mounted. */}
              {live ? <View className="-mb-3">{micBar}</View> : null}
              {noteField}
            </View>
            {mic}
          </View>
        </View>
      ) : (
        micBar
      )}
      <View testID="answers" className="mb-[9px] gap-[9px]">
        {tray.actions.map((a) => (
          <AnswerButton
            key={a.id}
            answer={{ key: a.id, label: a.label, primary: a.id === yes.id }}
            folded={down || writing || tall}
            busy={busy === a.id}
            disabled={!!busy}
            onPress={() => go(a)}
          />
        ))}
      </View>
      {writing ? null : <View className="flex-row items-center justify-center">{mic}</View>}
      {hint && !last && !writing ? <Text className="mt-2 text-center text-caption text-muted">{hint}</Text> : null}
    </View>
  );
  const { ghost, appearance } = lookOf(tray.agent ?? { ghost: 'base' });
  const evidence =
    c.media?.length || c.text || c.link ? (
      <View className="gap-4">
        {c.media?.length ? <CardMediaView card={{ kind: 'tray-item', id: item.id }} media={c.media} height={mediaHeight(room)} /> : null}
        {c.text ? (
          <Text testID="tray-text" className="text-base leading-6 text-ink" selectable>
            {c.text}
          </Text>
        ) : null}
        {c.link ? <LinkLine url={c.link} /> : null}
      </View>
    ) : null;

  return (
    <FocusTheme palette={palette}>
      <Animated.View key={item.id} testID="tray-card" {...responder.panHandlers} style={{ flex: 1, transform: [{ translateX: pan }, { rotate }] }}>
        <FocusHeader top={top} look={look} onClose={onClose} />
        <KeyboardFloat shrunk={down || writing} footer={footer} onScroll={(e) => setDown(e.nativeEvent.contentOffset.y > 48)} onRoom={measured}>
          <View className="px-5 pb-4" style={{ maxWidth: 560, width: '100%', alignSelf: 'center' }}>
            <CardFace title={c.title} context={c.detail} asker={{ name, ghost, appearance }} line={`${done + 1} de ${done + items.length}`} evidence={evidence} />
            {c.tags.length ? (
              <View className="mt-4 flex-row flex-wrap gap-2">
                {c.tags.map((t) => (
                  <Pill key={t} label={t} />
                ))}
              </View>
            ) : null}
            {tray.explanation ? <Text className="mt-5 text-footnote leading-5 text-muted">{tray.explanation}</Text> : null}
          </View>
        </KeyboardFloat>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: top + 2, left: 56, maxWidth: '70%', opacity: yesHint }} className="rounded-full bg-accent px-4 py-2">
          <Text numberOfLines={1} className="text-[15px] font-semibold text-on-accent">{yes.label}</Text>
        </Animated.View>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: top + 2, right: 20, maxWidth: '70%', opacity: secondHint }} className="rounded-full bg-card px-4 py-2">
          <Text numberOfLines={1} className="text-[15px] font-semibold text-ink">{second.label}</Text>
        </Animated.View>
      </Animated.View>
    </FocusTheme>
  );
}

/** The item's link, opened outside the app. */
function LinkLine({ url }: { url: string }) {
  const c = usePalette();
  const host = url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
  return (
    <Pressable accessibilityRole="link" accessibilityHint={url} onPress={() => void Linking.openURL(url)} hitSlop={8} className="min-h-11 justify-center self-start active:opacity-60">
      <Text className="text-base font-semibold" style={{ color: c.ink }} numberOfLines={1}>
        Abrir {host}
      </Text>
    </Pressable>
  );
}

/** After an answer: what it was, and «Deshacer» for a few seconds, while the agent doesn't have it. */
export function TrayToast({ move, onUndo, onClose }: { move: TrayMove; onUndo: () => void; onClose: () => void }) {
  return <MoveToast move={move} text={`${move.action.label}: ${move.item.content.title}`} onUndo={onUndo} onClose={onClose} undoID="tray-undo" />;
}
