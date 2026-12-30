import { describeError, type Decision, RULE_KIND } from '@ghostaff/shared';
import { type ReactElement, type ComponentRef, type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import { type AccessibilityActionEvent, type AccessibilityActionInfo, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, type RefreshControlProps, ScrollView, Text, View } from 'react-native';
import { AskBox } from '@/components/card/AskBox';
import { useCardMic } from '@/components/card/CardMic';
import { AnswerButton } from '@/components/decision/AnswerButton';
import { CardBody } from '@/components/decision/CardBody';
import { cardLook, useCardPalette } from '@/components/decision/look';
import { FocusTheme } from '@/components/FocusTheme';
import { Clock, Icon, X } from '@/components/icons';
import { StakesReveal } from '@/components/StakesReveal';
import { ErrorText } from '@/components/ui';
import { answersOf, type Choice, IN_WORDS } from '@/lib/deck';
import type { AnswerWords } from '@/lib/hooks/useDecisions';
import { KeyboardFloat } from '@/lib/keyboard';
import type { Room, Scroller } from '@/lib/room';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { askerOf } from '@/lib/team';
import { chatOf } from '@/lib/writeAboutCard';

/** The part of the page the footer may cover before its answers fold. */
const TALL = 2 / 3;

/** The «×» of a card in focus. */
export function FocusClose({ onPress }: { onPress: () => void }) {
  return (
    <Pressable testID="focus-close" accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onPress} hitSlop={8} className="h-11 w-11 items-center justify-center rounded-full active:opacity-60">
      <Icon icon={X} size={24} weight="bold" />
    </Pressable>
  );
}

// A card in focus (empresa-equipo-decision.md, decisions 6 and 9; its look, decision-card-colours.md): in the colour of
// what it asks, by day or after dark as the phone says, with that said at the top; everything about it in one scroll
// (CardBody); and always in reach of the thumb, its answers, one under another with what each does, and under them
// «Más tarde», with when it comes back, and the mic. While the person reads on or writes, the answers fold to their
// words; a footer that would still leave the page little room folds too, and what each answer does goes to the page
// (`tall`). The same view in the deck (DecisionDeck, which adds the gestures) and on a card's own screen (DecisionView, CardView).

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
  /** «Más tarde», in the deck: what a swipe left does, as a button. The card comes back at `tomorrowMorning`. */
  onLater?: () => void;
  /** Gives the answer, with the words in the box and a rule's text. A throw is said under the buttons. */
  onAnswer: (choice: Choice, words: AnswerWords) => Promise<void>;
  /** The answer already given (a decision opened from Registro): in the scroll, and no answer buttons. */
  answered?: ReactNode;
  /** It can no longer be answered here (an action that ran and failed): no answer buttons. */
  closed?: boolean;
  error?: string | null;
  /** «Deshacer» after a move in the deck. */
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
  const look = cardLook(card);
  const palette = useCardPalette()(card);
  const isRule = card.kind === RULE_KIND;
  const name = askerOf(card).name;
  const [note, setNote] = useState('');
  // The words on their way to the agent's chat: the answer waits, or they'd go twice.
  const [sending, setSending] = useState(false);
  const [signed, setSigned] = useState(card.ruleProposal ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  // A high-stakes choice that differs from the agent's pick, waiting to be kept or switched.
  const [held, setHeld] = useState<Choice | null>(null);
  const [writing, setWriting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const page = useRef<Scroller>(null);
  // Where what is under «Saber más» starts; once the page has moved toward it, the answers fold to leave it room.
  const fold = useRef(0);
  const [down, setDown] = useState(false);
  // Three long answers on a small phone, or large text: folded for good, or they'd cover what they answer.
  const [tall, setTall] = useState(false);
  const measured = (r: Room) => {
    setRoom(r);
    if (r.footer > r.height * TALL) setTall(true);
  };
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

  const answers = answersOf(card);
  const pick = answers.find((a) => a.pick);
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
    if (card.highStakes && pick && !c.pick) setHeld(c);
    else void send(c);
  };
  const scrolled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setDown(e.nativeEvent.contentOffset.y > 48);
    onScroll?.(e);
  };
  const off = !!busy || sending;
  const folded = down || writing || tall;
  const { mic, bar: micBar, live } = useCardMic({
    orgId: card.orgId,
    open: writing,
    hasWords: !!note.trim(),
    palette,
    label: `Hablar a ${name}`,
    onTap: () => setWriting((w) => !w),
    onText: (t) => {
      setNote((n) => (n.trim() ? `${n.trim()} ${t}` : t));
      setWriting(true);
    },
  });

  // Their last resort: they scroll on their own. Cut through the third button, so it shows there is more.
  const capped = answers.length > 2 && writing ? 140 : tall && room ? room.height * 0.4 : null;
  const buttons = answers.map((a) => (
    <AnswerButton
      key={a.key}
      answer={a}
      folded={folded}
      busy={busy === a.key}
      disabled={off || (isRule && a.answer === 'ok' && !signed.trim())}
      hint={inWords && !card.toDo && a.primary ? `Es lo que te recomienda ${name}` : undefined}
      onPress={() => choose(a)}
    />
  ));

  const footer = (
    <View className="px-5" style={{ maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      {/* Over the answers, so they stay where they are as it comes and goes. */}
      {toast ? <View className="mb-2.5">{toast}</View> : null}
      {live && !held && canWrite && !writing ? micBar : null}
      {writing && canWrite ? (
        <View className="mb-3">
          {/* The mic beside the box: with the keyboard up there is no room for a row of its own. */}
          <View className="flex-row items-end gap-2.5">
            <View className="flex-1">
              {/* While the mic records, its bar takes the box's place; the box stays mounted, words and all. */}
              {live && !held ? <View className="-mb-3">{micBar}</View> : null}
              <View style={live && !held ? { display: 'none' } : undefined}>
                <AskBox
                  card={card}
                  text={note}
                  onText={setNote}
                  disabled={!!busy}
                  onBusy={setSending}
                  autoFocus
                  {...(inWords ? { onSend: () => send(IN_WORDS) } : {})}
                />
              </View>
            </View>
            {held ? null : mic}
          </View>
          {note.trim() && canAnswer && !live ? (
            <Text testID="note-hint" className="mt-2 text-center text-footnote text-muted">
              {inWords
                ? 'Envíalo y esa es tu respuesta, o elige abajo y se lo lleva con ella.'
                : chatOf(card)
                  ? 'Envíaselo, o responde abajo y se lo lleva con tu respuesta.'
                  : 'Se lo lleva con tu respuesta.'}
            </Text>
          ) : null}
        </View>
      ) : null}
      {held && pick ? <StakesReveal chosen={held} pick={pick} agent={name} busy={!!busy} onKeep={() => void send(held)} onSwitch={() => void send(pick)} /> : null}
      {notMine ? (
        <Text testID="owner-signs" className="mb-2.5 text-center text-[15px] text-muted">
          La firma un propietario
        </Text>
      ) : null}
      {failed ?? error ? (
        <View className="mb-2.5">
          <ErrorText>{failed ?? error}</ErrorText>
        </View>
      ) : null}
      {held || !canWrite || live ? null : micBar}
      {!held && canAnswer ? (
        <View testID="answers" className="mb-[9px] gap-[9px]">
          {card.highStakes ? (
            <Text testID="pick-line" className="text-center text-[15px] leading-5 text-muted">
              Elige tú primero. Luego te digo qué haría yo.
            </Text>
          ) : null}
          {capped ? (
            <ScrollView testID="answers-scroll" nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: capped, flexGrow: 0 }} contentContainerStyle={{ gap: 9 }}>
              {buttons}
            </ScrollView>
          ) : (
            buttons
          )}
        </View>
      ) : null}
      {held || (writing && canWrite) ? null : (
        <View className="flex-row items-center justify-center gap-2.5">
          {onLater && (canAnswer || notMine) ? (
            <Pressable
              testID="deck-later"
              accessibilityRole="button"
              accessibilityLabel="Más tarde, mañana a las 8:00"
              onPress={off ? undefined : onLater}
              className="min-h-[60px] flex-1 flex-row items-center justify-center gap-3 rounded-full bg-raised py-2 active:opacity-70"
            >
              <Icon icon={Clock} size={24} weight="regular" />
              <View className="shrink">
                <Text className="text-[17px] font-semibold leading-[21px] text-ink">Más tarde</Text>
                <Text className="text-footnote text-muted">Mañana a las 8:00</Text>
              </View>
            </Pressable>
          ) : null}
          {canWrite ? mic : null}
        </View>
      )}
      {hint && !writing ? <Text className="mt-2 text-center text-caption text-muted">{hint}</Text> : null}
    </View>
  );

  return (
    <FocusTheme palette={palette}>
      <View style={{ paddingTop: top }} className="flex-row items-center justify-between pl-2 pr-5">
        <FocusClose onPress={onClose} />
        <View className="shrink flex-row items-center gap-2">
          <View testID="card-look" className="min-h-9 shrink flex-row items-center gap-1.5 rounded-full bg-accent py-1 pl-3 pr-3.5">
            <Icon icon={look.icon} size={20} color={palette.onAccent} weight="bold" />
            <Text numberOfLines={1} className="shrink text-[15px] font-semibold text-on-accent">{look.label}</Text>
          </View>
          {right}
        </View>
      </View>
      <KeyboardFloat shrunk={down || writing} footer={footer} refreshControl={refreshControl} onScroll={scrolled} onRoom={measured} scrollRef={page}>
        <View style={{ maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          <CardBody
            card={card}
            asked={asked}
            signed={signed}
            onSigned={canAnswer ? setSigned : undefined}
            streak={streak}
            answered={answered}
            outcomes={canAnswer && !tall ? undefined : answers}
            actions={actions}
            onAction={onAction}
            ghostRef={ghostRef}
            room={room}
            onFace={(h) => {
              fold.current = h;
            }}
            onMore={() => page.current?.scrollTo({ y: fold.current, animated: true })}
          />
        </View>
      </KeyboardFloat>
    </FocusTheme>
  );
}
