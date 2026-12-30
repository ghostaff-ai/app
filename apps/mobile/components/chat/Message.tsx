import { type ActionPart, type BlockKind, blockTitle, type ChatMessage, type Decision, type EditableField, type ForwardPart, importedFrom, isAccountAskPart, isActionPart, isAudioPart, isBrowserPart, isDecisionPart, isDecisionQuotePart, isDocumentPart, isProposalQuotePart, isForwardPart, isGuidePart, isKeyAskPart, isQuickRepliesPart, isQuotePart, isVoicePart, isWayInPart, MAIN_AGENT_NAME, messageBlocks, messageSources, messageText, type QuotePart, type Reaction, reactionChips, splitMentions, stepsOf } from '@ghostaff/shared';
import { describeError } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { memo, type ReactNode, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Image, PanResponder, Platform, Pressable, Text, View } from 'react-native';
import { AccountAskCard } from '@/components/chat/AccountAskCard';
import { BrowserCard } from '@/components/chat/BrowserCard';
import { KeyAskCard } from '@/components/chat/KeyAskCard';
import { Bubble, HugText, Stamp, StampRoom, stampWords, type Ticks, useDoubleTap } from '@/components/chat/Bubble';
import { FileBubble } from '@/components/chat/FileBubble';
import { QuotedPicture, QuotedWhat, quotedWords } from '@/components/chat/Quoted';
import { LinkCard } from '@/components/chat/LinkCard';
import { DecisionQuote, DecisionsInChat, ProposalQuote } from '@/components/chat/DecisionInChat';
import { GuideCard } from '@/components/chat/GuideCard';
import { QuickReplies } from '@/components/chat/QuickReplies';
import type { QuickPicks } from '@/lib/hooks/useQuickPicks';
import { WayInCard, type WayInControls } from '@/components/chat/WayInCard';
import { hasTable } from '@/components/chat/Markdown';
import { FlowingReply } from '@/components/chat/working/FlowingReply';
import { WorkingFace } from '@/components/chat/working/WorkingFace';
import { WorkingSteps } from '@/components/chat/working/WorkingSteps';
import { isPausedReply } from '@/components/chat/working/steps';
import { MessageBlocks } from '@/components/chat/MessageBlocks';
import { MessageSources } from '@/components/chat/MessageSources';
import { OnItsWay, useHeldUp } from '@/components/chat/OnItsWay';
import { VoiceNote } from '@/components/chat/VoiceNote';
import { Avatar } from '@/components/chat/Avatar';
import { AgentAudio } from '@/components/chat/AgentAudio';
import { ArrowsOutSimple, ArrowUUpLeft, ChatCircleDots, Clock, Icon, Prohibit, ShareFat, Stop } from '@/components/icons';
import { selection, tap } from '@/lib/haptics';
import { Announced, Field } from '@/components/ui';
import type { AskControls } from '@/lib/hooks/useAccountAsks';
import { emojiOnly, firstLink, personColour, personNameColour, timeOf } from '@/lib/chat';
import type { GuideControls } from '@/lib/hooks/useGuideCards';
import { useChatAgent } from '@/lib/chatAgent';
import { useSwapDrag } from '@/components/agent/SwapPanes';
import type { GhostLook } from '@/lib/team';
import { usePalette, useScheme } from '@/lib/theme';

// One message of a chat, as in WhatsApp (chat-like-whatsapp.md): everyone in
// a bubble, yours on the right, colleagues and agents on the left with their
// face and, on the first of a run, their name in their colour; an agent's
// bubble is wider and renders its markdown (decision 3, reversing team-chat.md
// decision 3). The time and your ticks sit inside. A voice note is its audio
// (voice.md); its transcript is one tap away in an agent's chat and out of
// sight in General, and the agents it was tagged for show above it.
// An agent's reply carries one status line (decision 4): what it is doing
// while it writes, then «Hecho · 3 s», which unfolds into its steps. One a
// routine started says so above it, «Tarea programada · Resumen de ventas» (agent-routines.md),
// and one of Dirección's questions «Pregunta de Dirección» (direccion-goes-after-you.md).

/**
 * Why the agent spoke without being written to: one of the viewer's routines, or the team's.
 * Up to two lines that wrap: a routine's title is a whole sentence, and on one
 * unwrapped line (the web's nowrap) its width would size the bubble past the screen.
 */
function RoutineLine({ title, question }: { title: string | null; question: boolean }) {
  const c = usePalette();
  const line = question ? `Pregunta de ${MAIN_AGENT_NAME}` : title ? `Tarea programada · ${title}` : 'Tarea programada';
  return (
    <View className="mb-1 flex-row items-start" accessibilityLabel={line}>
      <View className="mt-px">
        <Icon icon={question ? ChatCircleDots : Clock} size={14} color={c.muted} weight="regular" />
      </View>
      <Text className="ml-1 flex-shrink text-caption text-muted" numberOfLines={2}>
        {line}
      </Text>
    </View>
  );
}

/** What a screen reader calls each block an agent draws in its message. */
const BLOCK_NOUNS: Record<BlockKind, string> = {
  goal: 'meta',
  figure: 'cifra',
  series: 'gráfico',
  headlines: 'bloque',
  list: 'lista',
  bars: 'gráfico',
  table: 'tabla',
  cohorts: 'gráfico',
  gauges: 'medidores',
  readings: 'desglose',
  spans: 'gráfico',
};

/** A voice note's message: the tags written before the audio, the audio, and its transcript after it. */
function voiceOf(message: ChatMessage) {
  const at = message.parts.findIndex(isVoicePart);
  if (at < 0) return null;
  return {
    part: message.parts.find(isVoicePart)!,
    tags: messageText(message.parts.slice(0, at)),
    transcript: messageText(message.parts.slice(at + 1)),
  };
}

/** The text with @mentions in bold, as wide as its longest line, ending in the room for a floating stamp. */
function Body({ text, names, className }: { text: string; names: string[]; className: string }) {
  return (
    <HugText hugKey={text} stamp className={className}>
      {splitMentions(text, names).map((s, i) =>
        s.mention ? (
          <Text key={i} className="font-semibold">
            {s.text}
          </Text>
        ) : (
          s.text
        ),
      )}
      <StampRoom />
    </HugText>
  );
}

const ACTION_STATUS: Record<ActionPart['status'], string> = {
  pending: 'Pendiente de aprobación',
  running: 'Haciéndolo…',
  done: 'Hecho',
  failed: 'No se ha podido hacer',
  rejected: 'Rechazado',
};

/** The first link in a tool's answer, to open what was done. */
function linkIn(result: string | undefined): string | null {
  return result?.match(/https:\/\/[^\s"']+/)?.[0] ?? null;
}

/**
 * What an agent wants to do outside Ghostaff, waiting for an owner (apps/engine/
 * src/actions.ts). Nothing happens until someone presses «Aprobar». When its tool
 * lets them, whoever decides may change its text first («Editar»).
 */
export function ActionCard({
  action,
  canDecide,
  onDecide,
  onUndo,
}: {
  action: ActionPart;
  canDecide: boolean;
  onDecide?: (actionId: string, decision: 'approve' | 'reject', edits?: Record<string, string>) => Promise<void>;
  /** «Deshacer» on a done settings change: puts back what was there before. */
  onUndo?: (actionId: string) => Promise<{ status: 'undone' | 'failed'; result: string }>;
}) {
  const c = usePalette();
  const [busy, setBusy] = useState<'approve' | 'reject' | 'undo' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The texts being edited, by field; null while not editing.
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const editable = action.editable ?? [];
  const decide = async (d: 'approve' | 'reject') => {
    if (!onDecide) return;
    const edits = d === 'approve' && draft ? changedTexts(editable, draft) : undefined;
    if (edits === null) {
      setError('Ningún texto puede quedar vacío.');
      return;
    }
    setBusy(d);
    setError(null);
    try {
      if (edits && Object.keys(edits).length) await onDecide(action.actionId, d, edits);
      else await onDecide(action.actionId, d);
      setDraft(null);
    } catch {
      setError('No se ha podido. Inténtalo otra vez.');
    } finally {
      setBusy(null);
    }
  };
  const undo = async () => {
    if (!onUndo) return;
    setBusy('undo');
    setError(null);
    try {
      const out = await onUndo(action.actionId);
      if (out.status === 'failed') setError(out.result);
    } catch (e) {
      setError(
        e instanceof EngineError && e.code === 'changed_since'
          ? 'Ha cambiado desde entonces, así que ya no se deshace desde aquí.'
          : 'No se ha podido deshacer. Inténtalo otra vez.',
      );
    } finally {
      setBusy(null);
    }
  };
  const link = action.status === 'done' ? linkIn(action.result) : null;
  const pending = action.status === 'pending';
  const editing = pending && canDecide && draft !== null;
  const text = (
    <Text className="mt-1 text-caption text-muted" selectable={!(pending && canDecide)} numberOfLines={8}>
      {action.preview}
    </Text>
  );
  return (
    <View className="mt-2 rounded-xl border border-line bg-card p-3" accessibilityLabel={`Propuesta: ${action.label}. ${ACTION_STATUS[action.status]}`}>
      {pending && canDecide && !editing ? (
        // As a decision's card in the chat: a tap opens it whole, all it would do included.
        <Pressable testID="action-open" accessibilityRole="button" accessibilityHint="Abre la propuesta entera" onPress={() => router.push(`/decision/accion/${action.actionId}`)} className="active:opacity-70">
          <View className="flex-row items-start">
            <Text className="flex-1 text-footnote font-semibold text-ink">{action.label}</Text>
            <Icon icon={ArrowsOutSimple} size={16} color={c.muted} />
          </View>
          {action.preview ? text : null}
        </Pressable>
      ) : (
        <Text className="text-footnote font-semibold text-ink">{action.label}</Text>
      )}
      {editing ? (
        editable.map((f) => (
          <Field
            key={f.field}
            label={f.label}
            value={draft[f.field] ?? f.value}
            onChangeText={(t) => setDraft((d) => ({ ...(d ?? {}), [f.field]: t }))}
            maxLength={f.max}
            multiline={f.multiline}
            editable={busy === null}
          />
        ))
      ) : action.preview && !(pending && canDecide) ? (
        text
      ) : null}
      {editing ? null : (
        <Text className={`mt-2 text-caption ${action.status === 'failed' ? 'text-no' : action.status === 'done' && !action.undoneBy ? 'text-ok' : 'text-muted'}`}>
          {ACTION_STATUS[action.status]}
          {action.decidedBy && !pending ? ` · ${action.decidedBy}` : ''}
          {action.edited && !pending ? ' · con cambios' : ''}
          {action.undoneBy !== undefined ? ` · deshecho por ${action.undoneBy}` : ''}
        </Text>
      )}
      {action.status === 'failed' && action.result ? <Text className="mt-1 text-caption text-no">{action.result}</Text> : null}
      {link ? (
        <Text className="mt-1 text-caption text-accent" selectable>
          {link}
        </Text>
      ) : null}
      {pending && canDecide ? (
        <View className="mt-3 flex-row gap-2">
          <Pressable
            accessibilityRole="button"
            disabled={busy !== null}
            onPress={() => void decide('approve')}
            className="flex-1 items-center rounded-full bg-accent px-3 py-2"
          >
            {busy === 'approve' ? <ActivityIndicator size="small" /> : <Text className="text-footnote font-semibold text-on-accent">Aprobar</Text>}
          </Pressable>
          {editing ? (
            <Pressable
              accessibilityRole="button"
              disabled={busy !== null}
              onPress={() => {
                setDraft(null);
                setError(null);
              }}
              className="flex-1 items-center rounded-full border border-line bg-surface px-3 py-2"
            >
              <Text className="text-footnote font-semibold text-ink">Cancelar</Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={busy !== null}
              onPress={() => void decide('reject')}
              className="flex-1 items-center rounded-full border border-line bg-surface px-3 py-2"
            >
              {busy === 'reject' ? <ActivityIndicator size="small" /> : <Text className="text-footnote font-semibold text-ink">Rechazar</Text>}
            </Pressable>
          )}
        </View>
      ) : null}
      {pending && canDecide && !editing && editable.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Editar el texto antes de aprobar: ${action.label}`}
          disabled={busy !== null}
          onPress={() => setDraft(Object.fromEntries(editable.map((f) => [f.field, f.value])))}
          className="mt-1 min-h-11 items-center justify-center"
        >
          <Text className="text-footnote font-semibold text-accent">Editar</Text>
        </Pressable>
      ) : null}
      {action.status === 'done' && action.undoable && action.undoneBy === undefined && canDecide && onUndo ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Deshacer: ${action.label}`}
          disabled={busy !== null}
          onPress={() => void undo()}
          className="mt-1 min-h-11 items-center justify-center"
        >
          {busy === 'undo' ? <ActivityIndicator size="small" /> : <Text className="text-footnote font-semibold text-accent">Deshacer</Text>}
        </Pressable>
      ) : null}
      {pending && !canDecide ? <Text className="mt-2 text-caption text-muted">Lo aprueba quien es propietario de la empresa.</Text> : null}
      {error ? (
        <Announced className="mt-2 text-caption text-no">
          {error}
        </Announced>
      ) : null}
    </View>
  );
}

/**
 * The texts a person changed, by field; null when one is left empty (the engine
 * would refuse it). Only what differs from the agent's draft is sent.
 */
export function changedTexts(fields: readonly EditableField[], draft: Record<string, string>): Record<string, string> | null {
  const changed: Record<string, string> = {};
  for (const f of fields) {
    const value = draft[f.field];
    if (value === undefined || value === f.value) continue;
    if (!value.trim()) return null;
    changed[f.field] = value;
  }
  return changed;
}

/** What a reply quotes, or a forward carries: who said it, what it was and its words, with a bar in their colour. */
function QuoteBlock({ part, mine, onPress }: { part: QuotePart | ForwardPart; mine: boolean; onPress?: () => void }) {
  const c = usePalette();
  const nameColour = personNameColour(part.authorName, useScheme());
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`Responde a ${part.authorName}: ${quotedWords(part)}`}
      className="mb-1 flex-row overflow-hidden rounded-lg"
    >
      <View style={{ width: 3, backgroundColor: personColour(part.authorName) }} />
      <View className="shrink grow flex-row items-center" style={{ backgroundColor: mine ? c.mineSunk : c.sunk }}>
        <View className="shrink grow px-2 py-1">
          <Text className="text-caption font-semibold" style={{ color: nameColour }} numberOfLines={1}>
            {part.authorName}
          </Text>
          <QuotedWhat quote={part} lines={2} tone={mine ? 'mine' : 'theirs'} />
        </View>
        <QuotedPicture quote={part} />
      </View>
    </Pressable>
  );
}

/** A message's reactions under it: each emoji with how many; yours outlined. Tapping one toggles it as yours. */
function ReactionChips({ chips, onPress }: { chips: Array<{ emoji: string; count: number; mine: boolean }>; onPress?: (emoji: string | null) => void }) {
  return (
    <View testID="reactions" className="-mt-1 mb-0.5 flex-row flex-wrap gap-1 px-1">
      {chips.map((ch) => (
        <Pressable
          key={ch.emoji}
          accessibilityRole="button"
          accessibilityLabel={`${ch.emoji} ${ch.count}${ch.mine ? ', tuya' : ''}`}
          onPress={onPress ? () => onPress(ch.mine ? null : ch.emoji) : undefined}
          className={`flex-row items-center rounded-full border bg-card px-1.5 py-0.5 ${ch.mine ? 'border-ink' : 'border-line'}`}
        >
          <Text style={{ fontSize: 14 }}>{ch.emoji}</Text>
          {ch.count > 1 ? <Text className="ml-0.5 text-caption text-muted">{ch.count}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

/** How far a message is swiped before letting go replies to it. */
const REPLY_AT = 60;
/** Where the message stops following the finger: on a phone, from here the agent's widgets come in (SwapPanes)... */
const REPLY_MAX = 80;
/** ...and from here letting go stays on them instead of replying. */
const SWAP_AT = 150;

/**
 * Swipe a message right to reply to it, as in WhatsApp: it follows the finger, an arrow shows, and past a
 * point it replies. The phone ticks the moment the swipe crosses that point (and again if it comes back
 * and crosses once more), so the hand knows before letting go. Carried further in an agent's chat on a phone,
 * the same swipe brings its widgets instead of replying, with a tick of its own. The arrow is six views nobody sees
 * at rest, so a message gets it on its first swipe, and keeps it to fade as the message springs back.
 */
function SwipeToReply({ children, onReply }: { children: ReactNode; onReply: () => void }) {
  const c = usePalette();
  const x = useRef(new Animated.Value(0)).current;
  const armed = useRef(false);
  const [swiping, setSwiping] = useState(false);
  const swap = useSwapDrag();
  const pan = useMemo(
    () => {
      const back = () => {
        armed.current = false;
        Animated.spring(x, { toValue: 0, useNativeDriver: Platform.OS !== 'web' }).start();
      };
      return PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dx > 12 && Math.abs(g.dy) < 10,
        // The panes around it ask for the same swipe on every move: it is the message's until let go.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => setSwiping(true),
        onPanResponderMove: (_, g) => {
          x.setValue(Math.max(0, Math.min(REPLY_MAX, g.dx)));
          swap?.drag(Math.max(0, g.dx - REPLY_MAX));
          const past = g.dx > REPLY_AT;
          if (past && !armed.current) selection();
          armed.current = past;
        },
        onPanResponderRelease: (_, g) => {
          const swapped = !!swap && g.dx > SWAP_AT;
          swap?.end(swapped);
          if (g.dx > REPLY_AT && !swapped) onReply();
          back();
        },
        onPanResponderTerminate: () => {
          swap?.end(false);
          back();
        },
      });
    },
    [x, onReply, swap],
  );
  return (
    <View testID="swipe-to-reply" {...pan.panHandlers}>
      {swiping ? (
        <Animated.View testID="reply-arrow" className="absolute left-3 top-0 bottom-0 justify-center" style={{ opacity: x.interpolate({ inputRange: [0, REPLY_AT], outputRange: [0, 1] }) }}>
          <View className="h-8 w-8 items-center justify-center rounded-full bg-sunk">
            <Icon icon={ArrowUUpLeft} size={16} color={c.ink} />
          </View>
        </Animated.View>
      ) : null}
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

/** A message of only emoji: big, with no bubble, its stamp in a small pill beside it (as WhatsApp does). */
function EmojiMessage({
  text,
  mine,
  tail,
  name,
  label,
  nameColour,
  when,
  avatar,
  stamp,
  below,
  onLongPress,
  onReply,
  onDoubleTap,
}: {
  text: string;
  mine: boolean;
  tail: boolean;
  name: string | null;
  /** Who wrote it, for the screen reader (the name above is shown only in groups). */
  label: string;
  nameColour: string;
  /** Its time and ticks in words, read with it. */
  when: string;
  avatar: ReactNode;
  stamp: ReactNode;
  below: ReactNode;
  onLongPress?: () => void;
  onReply?: () => void;
  onDoubleTap?: () => void;
}) {
  const onPress = useDoubleTap(onDoubleTap);
  const body = (
    <View className={`flex-row px-3 ${mine ? 'justify-end' : 'justify-start'} ${tail ? 'mt-2' : 'mt-0.5'}`}>
      {mine ? null : <View style={{ width: 30 }}>{tail ? avatar : null}</View>}
      <View className={mine ? 'items-end' : 'ml-1 items-start'} style={{ maxWidth: '78%' }}>
        {name && tail ? (
          <View className="mb-0.5 rounded-[9px] bg-chip px-[7px] py-[2px]">
            <Text className="text-footnote font-semibold" style={{ color: nameColour }} numberOfLines={1}>
              {name}
            </Text>
          </View>
        ) : null}
        <Pressable
          testID="emoji-message"
          onPress={onPress}
          onLongPress={onLongPress}
          delayLongPress={350}
          accessibilityLabel={`${label}: ${text}. ${when}`}
          accessibilityHint={onLongPress ? 'Mantén pulsado para reaccionar, responder y más' : undefined}
          accessibilityActions={onLongPress ? [{ name: 'longpress', label: 'Opciones del mensaje' }] : undefined}
          onAccessibilityAction={onLongPress ? () => onLongPress() : undefined}
          className="flex-row items-end"
        >
          <Text className="text-ink" style={{ fontSize: 40, lineHeight: 46 }}>{text}</Text>
          <View className="mb-1 ml-1.5 rounded-[9px] bg-chip px-[7px] py-[2px]">{stamp}</View>
        </Pressable>
        {below}
      </View>
    </View>
  );
  return onReply ? <SwipeToReply onReply={onReply}>{body}</SwipeToReply> : body;
}

/**
 * What a message's cards can do, given only to the messages that have such a card: it changes with every word of a
 * reply being written, and the other messages would draw again for nothing (MessageView is memoised).
 */
export function cardControls(message: ChatMessage, controls: { asks?: AskControls; guides?: GuideControls; waysIn?: WayInControls }) {
  const has = (is: (p: ChatMessage['parts'][number]) => boolean) => message.parts.some(is);
  return {
    asks: has(isAccountAskPart) ? controls.asks : undefined,
    guides: has(isGuidePart) ? controls.guides : undefined,
    waysIn: has(isWayInPart) ? controls.waysIn : undefined,
  };
}

/**
 * Memoised: a chat's list has some twenty messages drawn at once, and only the one something happened to draws again.
 * So whatever a screen gives it must stay the same object while it means the same (__tests__/chatRedraws.test.tsx).
 */
export const MessageView = memo(function MessageView({
  message,
  mine,
  look,
  showAuthor,
  group = true,
  ticks,
  names,
  canDecide,
  onDecide,
  onUndo,
  onRetryTranscript,
  asks,
  routineTitle,
  routineQuestion = false,
  me,
  guides,
  transcript = 'tap',
  unplayed,
  reactions = [],
  onReact,
  onMenu,
  onReply,
  onAnswerInWords,
  onDoubleTap,
  onQuotePress,
  quickPicks,
  waysIn,
  onStop,
}: {
  message: ChatMessage;
  mine: boolean;
  /** How the agent who wrote it is drawn, when an agent did. */
  look?: GhostLook;
  /** The first of a run by the same author: its tail, name and avatar. */
  showAuthor: boolean;
  /** Several people write here: names on others' bubbles. */
  group?: boolean;
  /** Yours: sent, or read by everyone else. */
  ticks?: Ticks | null;
  /** Names that can be @mentioned, to highlight them. */
  names: string[];
  /** Whether the viewer may approve the agent's proposed actions (owners). */
  canDecide?: boolean;
  onDecide?: (actionId: string, decision: 'approve' | 'reject') => Promise<void>;
  /** «Deshacer» on a done settings card, for whoever decides it. */
  onUndo?: (actionId: string) => Promise<{ status: 'undone' | 'failed'; result: string }>;
  /** Asks again for a voice note's transcript. */
  onRetryTranscript?: (messageId: string) => Promise<void>;
  /** What an agent's cards asking for an account can do here (connector-in-chat.md). */
  asks?: AskControls;
  /** The title of the routine that started this answer, when the viewer sees it. */
  routineTitle?: string | null;
  /** That routine is one of Dirección's questions (checkIns.ts). */
  routineQuestion?: boolean;
  /** The viewer: a card for a routine they asked for is theirs to decide, owner or not. */
  me?: string;
  /** What an agent's guide cards can do here (guided-access.md). */
  guides?: GuideControls;
  /** A voice note's transcript: one tap away in an agent's chat, out of sight in General (chat-like-whatsapp.md, decision 5). */
  transcript?: 'tap' | 'none';
  /** Someone else's voice note that arrived since the person last read the chat. */
  unplayed?: boolean;
  /** Its reactions (chat-like-whatsapp.md, phase 2). */
  reactions?: Reaction[];
  /** Tapping a reaction chip: yours goes, someone else's emoji becomes yours too. */
  onReact?: (emoji: string | null) => void;
  /** Holding the message: its menu. */
  onMenu?: () => void;
  /** Swiping it right: reply to it. */
  onReply?: () => void;
  /** «Responder con mis palabras» on one of its decisions: the box answers it. */
  onAnswerInWords?: (decision: Decision) => void;
  /** Two quick taps on its bubble: 👍 as yours, or taken away if it was (as in Telegram). */
  onDoubleTap?: () => void;
  /** Tapping what it quotes: go to that message. */
  onQuotePress?: (messageId: string) => void;
  /** What its quick answers can do; given only for the chat's newest message, to someone who may write. */
  quickPicks?: QuickPicks;
  /** What Dirección's proposals of a way in can do here (WayInCard). */
  waysIn?: WayInControls;
  /** Stops this reply while it is written (stop_reply); given only to the one being written now. */
  onStop?: () => Promise<void>;
}) {
  const inChatOf = useChatAgent();
  const scheme = useScheme();
  const c = usePalette();
  const heldUp = useHeldUp(message.id);
  // A hand-off's card replaces its text part, which is only there for builds that do not know the card.
  const browser = message.parts.find(isBrowserPart);
  const text = browser ? '' : messageText(message.parts);
  const actions = message.parts.filter(isActionPart);
  const accountAsks = message.parts.filter(isAccountAskPart);
  const keyAsks = message.parts.filter(isKeyAskPart);
  const guideParts = message.parts.filter(isGuidePart);
  const decisions = message.parts.filter(isDecisionPart);
  const quick = message.parts.find(isQuickRepliesPart);
  const wayIns = message.parts.filter(isWayInPart);
  const quote = message.parts.find(isDecisionQuotePart);
  const proposalQuote = message.parts.find(isProposalQuotePart);
  const time = timeOf(message.createdAt);
  const stamped = { time, ticks: mine ? ticks : null, edited: !!message.editedAt, from: importedFrom(message.importKey) };
  const tail = showAuthor;
  const colour = personNameColour(message.authorUserId ?? message.authorAgentId ?? message.authorName, scheme);
  const chips = reactionChips(reactions, me);
  const below = chips.length ? <ReactionChips chips={chips} onPress={onReact} /> : null;
  const quoteParts = message.parts.filter(isQuotePart);
  const forwards = message.parts.filter(isForwardPart);
  const quoteBlocks = (mine: boolean) => (
    <>
      {forwards.map((f) => (
        <View key={`f-${f.messageId}`}>
          <View className="mb-1 flex-row items-center">
            <Icon icon={ShareFat} size={13} color={mine ? c.mineMuted : c.muted} />
            <Text className={`ml-1 text-caption italic ${mine ? 'text-mine-muted' : 'text-muted'}`}>Reenviado desde {f.from}</Text>
          </View>
          <QuoteBlock part={f} mine={mine} />
        </View>
      ))}
      {quoteParts.map((q) => (
        <QuoteBlock key={`q-${q.messageId}`} part={q} mine={mine} onPress={onQuotePress ? () => onQuotePress(q.messageId) : undefined} />
      ))}
    </>
  );

  if (message.deletedAt) {
    const mineDeleted = message.authorKind === 'person' && message.authorUserId === me;
    return (
      <Bubble
        mine={mineDeleted}
        tail={tail}
        name={group && !mineDeleted ? message.authorName : null}
        nameColour={colour}
        avatar={<Avatar name={message.authorName} id={message.authorUserId ?? message.authorName} />}
        stamp={<Stamp time={time} mine={mineDeleted} />}
        stampFloat
      >
        <View className="flex-row items-center" accessibilityLabel="Se eliminó este mensaje">
          <Icon icon={Prohibit} size={15} color={mineDeleted ? c.mineMuted : c.muted} />
          <Text className={`ml-1.5 text-[15px] italic ${mineDeleted ? 'text-mine-muted' : 'text-muted'}`}>
            {mineDeleted ? 'Eliminaste este mensaje' : 'Se eliminó este mensaje'}
          </Text>
          <StampRoom beside />
        </View>
      </Bubble>
    );
  }

  const audio = message.parts.filter(isAudioPart);

  if (message.authorKind === 'agent') {
    // What a run left in its outbox (phone-first-replies.md): a picture in the bubble, a PDF as a card that opens it.
    const files = message.parts.filter(isDocumentPart);
    // What it drew (sede-and-trays.md, decision 7): the bubble takes its whole width, so a chart has room.
    const drawn = messageBlocks(message.parts);
    // The record's files its answer comes from (agent-memory.md decision 17).
    const sources = messageSources(message.parts);
    const said = [text, browser?.motivo, ...drawn.map((b) => `${BLOCK_NOUNS[b.kind]} «${blockTitle(b)}»`), ...audio.map((a) => `audio «${a.title}»`), ...files.map((f) => f.name), ...(sources?.paths ?? [])].filter(Boolean).join(', ');
    const working = message.state === 'working';
    // Waiting for an AI account, or a job paused at its limit: still «working», but nothing is being done meanwhile.
    const paused = isPausedReply(message);
    // Its words end the bubble when nothing is drawn under them: the time sits on their last line.
    const quickShown = !!quick && !!quickPicks && message.state === 'done';
    const textLast =
      !!text && !drawn.length && !sources && !audio.length && !files.length && !actions.length && !accountAsks.length && !keyAsks.length && !browser && !guideParts.length && !decisions.length && !wayIns.length && !quickShown;
    // Alive while it works (agent-working-look.md, decision 1).
    const picture = <WorkingFace ghost={look?.ghost ?? 'base'} appearance={look?.appearance ?? null} state={message.state} paused={paused} writing={working && !paused && !!text.trim()} />;
    // Its ghost opens its chat, from any other; in its own chat, its sheet, as the header does.
    const agentId = message.authorAgentId;
    const own = !!agentId && agentId === inChatOf;
    const face = agentId ? (
      <Pressable
        testID="message-agent-face"
        accessibilityRole="button"
        accessibilityLabel={own ? `Ver la ficha de ${message.authorName}` : `Abrir el chat de ${message.authorName}`}
        onPress={() => router.push(own ? `/agente/${agentId}/ajustes?thread=${message.threadId}` : `/chat/${agentId}`)}
        hitSlop={8}
        className="active:opacity-60"
      >
        {picture}
      </Pressable>
    ) : (
      picture
    );
    const agentBubble = (
      <Bubble
        mine={false}
        tail={tail}
        name={message.authorName}
        nameColour={colour}
        avatar={face}
        wide
        fill={drawn.length > 0 || decisions.length > 0 || hasTable(text)}
        stamp={<Stamp time={time} mine={false} />}
        stampFloat={textLast}
        accessibilityLabel={`${message.authorName}: ${said}. ${time}`}
        below={below}
        onLongPress={message.state === 'working' ? undefined : onMenu}
        onDoubleTap={message.state === 'working' ? undefined : onDoubleTap}
      >
        {message.routineId ? <RoutineLine title={routineTitle ?? null} question={routineQuestion} /> : null}
        <WorkingSteps steps={stepsOf(message)} state={message.state} hasText={!!text.trim()} paused={paused} stopped={!!message.stoppedAt} />
        <FlowingReply text={text} names={names} working={working} stamp={textLast} />
        {working && onStop ? <StopReply onStop={onStop} /> : null}
        <MessageBlocks blocks={drawn} />
        {sources ? <MessageSources paths={sources.paths} missing={sources.missing} /> : null}
        {audio.map((a) => (
          <AgentAudio key={a.path} part={a} author={message.authorName} />
        ))}
        {files.map((f) => (
          <FileBubble key={f.path} part={f} mine={false} onHold={message.state === 'working' ? undefined : onMenu} />
        ))}
        {actions.map((a) => (
          // An action is decided once the agent has finished writing its message.
          <ActionCard
            key={a.actionId}
            action={a}
            canDecide={(a.decider === 'requester' ? !!me && a.requestedBy === me : !!canDecide) && message.state !== 'working'}
            onDecide={onDecide}
            onUndo={onUndo}
          />
        ))}
        {accountAsks.map((a) => (
          <AccountAskCard key={a.askId} ask={a} controls={asks} writing={message.state === 'working'} />
        ))}
        {keyAsks.map((k) => (
          <KeyAskCard key={k.name} ask={k} />
        ))}
        {browser ? <BrowserCard part={browser} me={me} /> : null}
        {guideParts.map((g) => (
          <GuideCard key={g.guideId} guide={g} controls={guides} writing={message.state === 'working'} />
        ))}
        {decisions.length ? <DecisionsInChat parts={decisions} writing={message.state === 'working'} onWords={onAnswerInWords} /> : null}
        {wayIns.map((w) => (
          <WayInCard key={w.way} part={w} controls={waysIn} writing={message.state === 'working'} />
        ))}
        {quickShown && quick && quickPicks ? <QuickReplies options={quick.options} multiple={quick.multiple === true} controls={quickPicks} /> : null}
      </Bubble>
    );
    return onReply ? <SwipeToReply onReply={onReply}>{agentBubble}</SwipeToReply> : agentBubble;
  }

  const voice = voiceOf(message);
  const files = message.parts.filter(isDocumentPart);
  const content = voice ? (
    <>
      {voice.tags ? <Body text={voice.tags} names={names} className={`mb-1 text-footnote text-ink`} /> : null}
      <VoiceNote
        part={voice.part}
        author={message.authorName}
        authorId={message.authorUserId}
        messageId={message.id}
        transcript={transcript === 'none' ? null : voice.transcript}
        createdAt={message.createdAt}
        imported={!!message.importKey}
        // An imported note is retried by importing again.
        onRetry={mine && !message.importKey && onRetryTranscript && (transcript === 'tap' || voice.tags) ? () => onRetryTranscript(message.id) : undefined}
        tone={mine ? 'mine' : 'theirs'}
        unplayed={unplayed}
        stamp={<Stamp {...stamped} mine={mine} />}
      />
    </>
  ) : (
    text ? <Body text={text} names={names} className={`text-base leading-[22px] text-ink`} /> : null
  );
  if (!voice && !files.length && !heldUp && !quote && !quoteParts.length && !forwards.length && !firstLink(text) && emojiOnly(text)) {
    return (
      <EmojiMessage
        text={text.trim()}
        mine={mine}
        tail={tail}
        name={group && !mine ? message.authorName : null}
        label={mine ? 'Tú' : message.authorName}
        when={stampWords(stamped)}
        nameColour={colour}
        avatar={<Avatar name={message.authorName} id={message.authorUserId ?? message.authorName} />}
        stamp={<Stamp {...stamped} mine={mine} />}
        below={below}
        onLongPress={onMenu}
        onReply={onReply}
        onDoubleTap={onDoubleTap}
      />
    );
  }
  const bubble = (
    <Bubble
      mine={mine}
      tail={tail}
      name={group && !mine ? message.authorName : null}
      nameColour={colour}
      avatar={<Avatar name={message.authorName} id={message.authorUserId ?? message.authorName} />}
      stamp={voice ? undefined : <Stamp {...stamped} mine={mine} />}
      stampFloat={!voice && !!text && !heldUp}
      accessibilityLabel={`${mine ? 'Tú' : message.authorName}: ${voice ? 'nota de voz' : files.length ? `${files.map((f) => f.name).join(', ')}${text ? `. ${text}` : ''}` : text}. ${stampWords(stamped)}`}
      below={below}
      onLongPress={onMenu}
      onDoubleTap={onDoubleTap}
    >
      {quote ? <DecisionQuote part={quote} mine={mine} /> : null}
      {proposalQuote ? <ProposalQuote part={proposalQuote} mine={mine} /> : null}
      {quoteBlocks(mine)}
      {files.map((f) => (
        <FileBubble key={f.path} part={f} mine={mine} onHold={onMenu} />
      ))}
      {!voice && firstLink(text) ? <LinkCard url={firstLink(text)!} mine={mine} /> : null}
      {content}
      {!voice && heldUp ? <OnItsWay messageId={message.id} /> : null}
    </Bubble>
  );
  return onReply ? <SwipeToReply onReply={onReply}>{bubble}</SwipeToReply> : bubble;
});

/**
 * «Detener» on the reply being written, beside the agent writing it, so the box below stays still (Álvaro,
 * 2026-12-13). What went wrong stopping it is said right there.
 */
function StopReply({ onStop }: { onStop: () => Promise<void> }) {
  const c = usePalette();
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stop = async () => {
    if (stopping) return;
    setError(null);
    setStopping(true);
    try {
      await onStop();
      tap();
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setStopping(false);
    }
  };
  return (
    <View className="mt-1">
      <Pressable
        testID="stop-reply"
        accessibilityRole="button"
        accessibilityLabel="Detener la respuesta"
        accessibilityState={{ busy: stopping }}
        onPress={() => void stop()}
        hitSlop={6}
        className="min-h-11 flex-row items-center self-start active:opacity-60"
      >
        {stopping ? <ActivityIndicator size="small" color={c.muted} /> : <Icon icon={Stop} size={14} color={c.muted} weight="fill" />}
        <Text className="ml-1.5 text-footnote font-semibold text-muted">Detener</Text>
      </Pressable>
      {error ? (
        <Announced testID="stop-error" className="text-footnote text-no">
          No se ha detenido. {error}
        </Announced>
      ) : null}
    </View>
  );
}
