import { describeError, type Decision, RULE_KIND } from '@ghostaff/shared';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ReactElement, type ComponentRef, type ReactNode, type Ref, useCallback, useEffect, useRef, useState } from 'react';
import { type AccessibilityActionEvent, type AccessibilityActionInfo, ActivityIndicator, Modal, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, type RefreshControlProps, Text, View } from 'react-native';
import { AskBox } from '@/components/card/AskBox';
import { CardBody } from '@/components/decision/CardBody';
import { FocusTheme } from '@/components/FocusTheme';
import { CaretDown, Icon, X } from '@/components/icons';
import { StakesReveal } from '@/components/StakesReveal';
import { Button, ErrorText } from '@/components/ui';
import { type BarButton, barOf, type Choice, IN_WORDS } from '@/lib/deck';
import type { AnswerWords } from '@/lib/hooks/useDecisions';
import { KeyboardFloat } from '@/lib/keyboard';
import type { Room, Scroller } from '@/lib/room';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useCardMic } from '@/components/card/CardMic';
import { askerOf } from '@/lib/team';
import { DARK, usePalette } from '@/lib/theme';
import { chatOf } from '@/lib/writeAboutCard';

/** The «×» of a card in focus. */
export function FocusClose({ onPress }: { onPress: () => void }) {
  return (
    <Pressable testID="focus-close" accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onPress} hitSlop={8} className="h-11 w-11 items-center justify-center rounded-full active:opacity-60">
      <Icon icon={X} size={22} color={DARK.muted} weight="bold" />
    </Pressable>
  );
}

// A card in focus (empresa-equipo-decision.md, decisions 6 and 9; version C): dark whatever the
// phone says, everything about it in one scroll (CardBody), and floating over it, always in reach of
// the thumb, three round buttons: «No», write to the agent, and the pick, with «Saber más» under them. The page stays
// visible around them, with no band behind (Álvaro, 2026-12-09); only the words among them get a backdrop of their own. The same view in the deck
// (DecisionDeck, which adds the gestures) and on a card's own screen (DecisionView, CardView).

export function FocusCard({
  card,
  asked,
  streak,
  top,
  right,
  onClose,
  onLater,
  onAnswer,
  answered,
  closed,
  error,
  toast,
  hint,
  refreshControl,
  onScroll,
  onComposing,
  actions,
  onAction,
  ghostRef,
}: {
  card: Decision;
  asked?: boolean;
  streak?: number | null;
  /** The room above the top row: the status bar. */
  top: number;
  /** At the end of the top row: the space's logo, in the deck. */
  right?: ReactNode;
  /** «×»: back to Equipo from the deck, back to where it was opened from elsewhere. */
  onClose: () => void;
  /** «Más tarde», in the deck: what a swipe left does, as a button. */
  onLater?: () => void;
  /** Gives the answer, with the words in the box and a rule's text. A throw is said under the buttons. */
  onAnswer: (choice: Choice, words: AnswerWords) => Promise<void>;
  /** The answer already given (a decision opened from Registro): in the scroll, and no answer buttons. */
  answered?: ReactNode;
  /** It can no longer be answered here (an action that ran and failed): no answer buttons. */
  closed?: boolean;
  error?: string | null;
  /** «Deshacer» after a move in the deck: it takes the hint's place. */
  toast?: ReactNode;
  hint?: string | null;
  refreshControl?: ReactElement<RefreshControlProps>;
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** Whether the box is open or holds words: the deck takes no gesture meanwhile. */
  onComposing?: (on: boolean) => void;
  /** The deck's gestures for a screen reader, on the question. */
  actions?: AccessibilityActionInfo[];
  onAction?: (e: AccessibilityActionEvent) => void;
  /** The ghost on top of the card, for the deck's fold (DecisionDeck). */
  ghostRef?: Ref<ComponentRef<typeof View>>;
}) {
  const isRule = card.kind === RULE_KIND;
  const name = askerOf(card).name;
  const [note, setNote] = useState('');
  // The words on their way to the agent's chat: the answer waits, or they'd go twice.
  const [sending, setSending] = useState(false);
  const [signed, setSigned] = useState(card.ruleProposal ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  // A high-stakes choice that differs from the agent's pick, waiting to be kept or switched.
  const [held, setHeld] = useState<Choice | null>(null);
  const [sheet, setSheet] = useState(false);
  const [writing, setWriting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const page = useRef<Scroller>(null);
  // Where what is under «Saber más» starts; once the page has moved toward it, the button has done its job.
  const fold = useRef(0);
  const [down, setDown] = useState(false);
  // The box for words makes the footer taller while it is open: the first view keeps its height.
  const writingRef = useRef(writing);
  writingRef.current = writing;
  const keepRoom = useCallback((r: Room) => {
    if (!writingRef.current) setRoom(r);
  }, []);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  useEffect(() => {
    if (card.ruleProposal) setSigned(card.ruleProposal);
  }, [card.ruleProposal]);
  useEffect(() => onComposing?.(writing || !!note.trim()), [writing, note, onComposing]);

  // Light text on the dark, while this screen is in front: drawn, so that a player closed over it goes back to it.
  const [front, setFront] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFront(true);
      return () => setFront(false);
    }, []),
  );

  const bar = barOf(card);
  const pick = bar.right.choice?.pick ? bar.right.choice : [bar.left?.choice, ...bar.sheet].find((c) => c?.pick);
  const keyOf = (c: Choice) => c.option ?? c.answer;
  // An agent's rule is an owner's to answer (the database refuses anyone else): the others read it.
  const { organizations } = useActiveOrg();
  const notMine = !!card.ownerSigns && !answered && organizations.find((o) => o.id === card.orgId)?.role !== 'owner';
  const canAnswer = !answered && !closed && !notMine;
  const canWrite = canAnswer || !!chatOf(card);
  // A decision's words, sent, are its answer (Álvaro, 2026-12-13); an action or a photo's proposal is yes or no.
  const inWords = canAnswer && !card.action && !card.proposal;

  const send = async (c: Choice) => {
    setBusy(keyOf(c));
    setFailed(null);
    setSheet(false);
    try {
      await onAnswer(c, { ...(note.trim() ? { note: note.trim() } : {}), ...(isRule && c.answer === 'ok' ? { signedText: signed.trim() } : {}) });
      if (!alive.current) return;
      setNote('');
      setHeld(null);
      setWriting(false);
    } catch (e) {
      if (alive.current) setFailed(describeError(e).text);
    } finally {
      if (alive.current) setBusy(null);
    }
  };
  // A high-stakes choice other than the pick is held, to show the pick before it goes.
  const choose = (c: Choice) => {
    if (card.highStakes && pick && !c.pick) {
      setSheet(false);
      setHeld(c);
    } else void send(c);
  };
  const scrolled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setDown(e.nativeEvent.contentOffset.y > 48);
    onScroll?.(e);
  };
  const press = (b: BarButton) => (b.choice ? choose(b.choice) : setSheet(true));
  const off = !!busy || sending;
  // Both answers are circles when both words are short («No», «Sí»), else both pills as wide as their half.
  const wide = [bar.left?.label, bar.right.label].some((l) => (l ?? '').length > 3);
  const { mic, bar: micBar, live } = useCardMic({
    orgId: card.orgId,
    open: writing,
    hasWords: !!note.trim(),
    label: `Hablar a ${name}`,
    onTap: () => setWriting((w) => !w),
    onText: (t) => {
      setNote((n) => (n.trim() ? `${n.trim()} ${t}` : t));
      setWriting(true);
    },
  });

  const footer = (
    <View pointerEvents="box-none" className="px-5" style={{ maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      {/* While the mic records, its bar takes the box's place; the box stays mounted, words and all. */}
      {live && !held && canWrite ? micBar : null}
      {writing && canWrite ? (
        <View className="mb-3" style={live && !held ? { display: 'none' } : undefined}>
          <AskBox
            card={card}
            text={note}
            onText={setNote}
            disabled={!!busy}
            onBusy={setSending}
            autoFocus
            {...(inWords ? { onSend: () => send(IN_WORDS) } : {})}
          />
          {note.trim() && canAnswer ? (
            <Backed>
              <Text testID="note-hint" className="text-footnote text-muted">
                {inWords
                  ? 'Envíalo y esa es tu respuesta, o elige abajo y se lo lleva con ella.'
                  : chatOf(card)
                    ? 'Envíaselo, o responde abajo y se lo lleva con tu respuesta.'
                    : 'Se lo lleva con tu respuesta.'}
              </Text>
            </Backed>
          ) : null}
        </View>
      ) : null}
      {held && pick ? (
        <Backed wide>
          <StakesReveal chosen={held} pick={pick} agent={name} busy={!!busy} onKeep={() => void send(held)} onSwitch={() => void send(pick)} />
        </Backed>
      ) : null}
      {notMine ? (
        <Backed>
          <Text testID="owner-signs" className="text-footnote text-muted">
            La firma un propietario
          </Text>
        </Backed>
      ) : null}
      {failed ?? error ? (
        <Backed>
          <ErrorText>{failed ?? error}</ErrorText>
        </Backed>
      ) : null}
      {held || !canWrite || live ? null : micBar}
      {held ? null : (
        // The mic in the middle of the screen, and the answers either side of it the same size (Álvaro, 2026-12-13).
        <View pointerEvents="box-none" className="mt-2 flex-row items-center gap-5">
          <View pointerEvents="box-none" className="flex-1 items-end">
            {canAnswer && bar.left ? <Round button={bar.left} busy={busy === bar.left.key} disabled={off} wide={wide} onPress={() => press(bar.left!)} /> : null}
          </View>
          {canWrite ? mic : null}
          <View pointerEvents="box-none" className="flex-1 items-start">
            {canAnswer ? (
              <Round
                button={bar.right}
                busy={busy === bar.right.key}
                disabled={off || (isRule && bar.right.key === 'ok' && !signed.trim())}
                hint={inWords && !card.toDo && bar.right.primary ? `Es lo que te recomienda ${name}` : undefined}
                wide={wide}
                onPress={() => press(bar.right)}
              />
            ) : null}
          </View>
        </View>
      )}
      {/* Under the buttons (Álvaro, 2026-12-14). Scrolled, it goes unseen but keeps its place, so nothing above it moves. */}
      {held || writing ? null : (
        <View pointerEvents={down ? 'none' : 'auto'} className="mt-1 items-center" style={{ opacity: down ? 0 : 1 }} accessibilityElementsHidden={down} importantForAccessibility={down ? 'no-hide-descendants' : 'auto'}>
          <Pressable
            testID="card-more"
            accessibilityRole="button"
            onPress={() => page.current?.scrollTo({ y: fold.current, animated: true })}
            className="min-h-11 flex-row items-center gap-1.5 rounded-full px-4 active:opacity-60"
            style={{ backgroundColor: `${DARK.surface}F0` }}
          >
            <Text className="text-footnote font-semibold text-muted">Saber más</Text>
            <Icon icon={CaretDown} size={14} color={DARK.muted} weight="bold" />
          </Pressable>
        </View>
      )}
      {/* The toast brings its own backdrop, and its row needs the footer's whole width. */}
      {toast ? toast : hint ? (
        <Backed>
          <Text className="text-center text-caption text-muted">{hint}</Text>
        </Backed>
      ) : null}
    </View>
  );

  return (
    <FocusTheme>
      {front ? <StatusBar style="light" /> : null}
      <View style={{ paddingTop: top }} className="flex-row items-center justify-between px-3">
        <FocusClose onPress={onClose} />
        <View className="flex-row items-center gap-2 pr-2">
          {onLater && (canAnswer || notMine) ? (
            <Pressable testID="deck-later" accessibilityRole="button" onPress={off ? undefined : onLater} hitSlop={8} className="min-h-11 justify-center px-3 active:opacity-60">
              <Text className="text-[15px] font-semibold text-muted">Más tarde</Text>
            </Pressable>
          ) : null}
          {right}
        </View>
      </View>
      <KeyboardFloat clear footer={footer} refreshControl={refreshControl} onScroll={scrolled} onRoom={keepRoom} scrollRef={page}>
        <View style={{ maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          <CardBody
            card={card}
            asked={asked}
            signed={signed}
            onSigned={canAnswer ? setSigned : undefined}
            streak={streak}
            answered={answered}
            actions={actions}
            onAction={onAction}
            ghostRef={ghostRef}
            room={room}
            onFace={(h) => {
              fold.current = h;
            }}
          />
        </View>
      </KeyboardFloat>
      <Modal visible={sheet} transparent animationType="fade" onRequestClose={() => setSheet(false)}>
        <FocusTheme style={{ backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" className="flex-1" onPress={() => setSheet(false)} />
          <View testID="other-sheet" className="gap-2.5 rounded-t-[28px] bg-card px-5 pb-10 pt-5">
            <Text className="mb-1 text-footnote font-semibold text-muted">{bar.right.key === 'choose' ? 'Elige una opción' : 'Las otras opciones'}</Text>
            {bar.sheet.map((c) => (
              <Button key={keyOf(c)} testID={`choice-${keyOf(c)}`} label={c.label} variant="secondary" disabled={off} onPress={() => choose(c)} />
            ))}
            <Button label="Cancelar" variant="plain" onPress={() => setSheet(false)} />
          </View>
        </FocusTheme>
      </Modal>
    </FocusTheme>
  );
}

/** Words among the floating buttons, readable over the page that scrolls behind them. */
function Backed({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <View className={`mt-2 rounded-2xl px-3 py-2 ${wide ? 'self-stretch' : 'self-center'}`} style={{ backgroundColor: `${DARK.surface}F0`, maxWidth: '100%' }}>
      {children}
    </View>
  );
}

/**
 * A round answer button for the thumb: a circle for a short word, a wider pill for an option's words. `wide` fills
 * its slot instead, so two of them side by side are the same size. Also a tray's (TrayDeck).
 */
export function Round({ button, busy, disabled, wide, hint, onPress }: { button: BarButton; busy: boolean; disabled: boolean; wide?: boolean; hint?: string; onPress: () => void }) {
  const c = usePalette();
  return (
    <Pressable
      testID={`choice-${button.key}`}
      accessibilityRole="button"
      accessibilityLabel={button.accessibilityLabel}
      accessibilityHint={hint}
      accessibilityState={{ disabled, busy }}
      onPress={disabled ? undefined : onPress}
      className={`h-[72px] items-center justify-center rounded-full px-4 ${wide ? 'w-full max-w-[150px]' : 'min-w-[72px] max-w-[150px]'} ${button.primary ? 'bg-accent' : 'border-[1.5px] border-raised bg-card'} ${disabled ? 'opacity-40' : 'active:opacity-70'}`}
    >
      {busy ? (
        <ActivityIndicator color={button.primary ? c.onAccent : c.ink} />
      ) : (
        <Text numberOfLines={2} className={`text-center text-[15px] font-semibold leading-5 ${button.primary ? 'text-on-accent' : 'text-ink'}`}>
          {button.label}
        </Text>
      )}
    </Pressable>
  );
}

