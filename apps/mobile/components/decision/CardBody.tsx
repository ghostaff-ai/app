import { type Decision, type DecisionSource, FACE_WORDS, faceOf, overFace, RULE_KIND } from '@ghostaff/shared';
import { AUTONOMY_STREAK } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { type AccessibilityActionEvent, type AccessibilityActionInfo, Linking, Pressable, Text, TextInput, View } from 'react-native';
import { CardMediaView, MEDIA_HEIGHT } from '@/components/card/CardMedia';
import { CardOrigin } from '@/components/card/CardOrigin';
import { DecisionBlocks, splitBlocks, unmarked } from '@/components/decision/DecisionBlocks';
import { CardGhost } from '@/components/ghost/CardGhost';
import { CaretDown, Icon } from '@/components/icons';
import { BlockView } from '@/components/photo/PhotoView';
import type { Choice } from '@/lib/deck';
import { dueLabel } from '@/lib/format';
import type { Room } from '@/lib/room';
import { askerOf } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// A card in one scroll with two layers (card-media.md, Álvaro 2026-12-12; decision-card-colours.md, Jaime 2026-12-30).
// The first view is what it takes to answer: the question, one short sentence of context beside the ghost of who asks,
// and under them, on a card the ghost looks over, what shows it: the video, the first drawing, the rule to sign. What
// each answer does is on its own button (FocusCard).
// It fills the screen, so the rest, under «Saber más», shows only to who scrolls: the whole explanation, the other
// drawings, the quote and its sources, and «Cómo surgió». A context too long for the first view is under it too
// (faceOf). The same body in the deck and on the card's own screen (decision/[id], decision/accion/[id], decision/foto/[agentId]).

export function CardBody({
  card,
  asked,
  signed,
  onSigned,
  streak,
  answered,
  outcomes,
  actions,
  onAction,
  ghostRef,
  room,
  onFace,
  onMore,
}: {
  card: Decision;
  /** The person wrote to the agent about it already. */
  asked?: boolean;
  /** A rule's text as it will be signed, editable until it is. */
  signed?: string;
  onSigned?: (text: string) => void;
  /** OKs in a row for this kind, toward the agent doing it alone. */
  streak?: number | null;
  /** An answer already given: right under the question, since it is what the card is now. */
  answered?: ReactNode;
  /** The answers and what each does, to read: when no button says it (answered, not theirs to answer, or folded). */
  outcomes?: Choice[];
  /** The deck's gestures, as a screen reader's actions on the question. */
  actions?: AccessibilityActionInfo[];
  onAction?: (e: AccessibilityActionEvent) => void;
  /** The ghost on top, for the deck to fold an answered card into (DecisionDeck). */
  ghostRef?: Ref<ComponentRef<typeof View>>;
  /** What the first view fills: everything past it waits under the fold. */
  room?: Room | null;
  /** The first view's height: where what is under the fold starts, for «Saber más». */
  onFace?: (height: number) => void;
  /** «Saber más»: takes the page to what is under the fold. */
  onMore: () => void;
}) {
  const c = usePalette();
  const face = faceOf(card);
  const asker = askerOf(card);
  const isRule = card.kind === RULE_KIND;
  const due = card.dueOn && !card.answer ? dueLabel(card.dueOn) : null;
  const plainDecision = !card.action && !card.proposal && !isRule;
  // A high-stakes card says the agent's pick only once the person has chosen, so its drawings don't mark it either.
  const blocks = card.highStakes && !card.answer ? unmarked(card.blocks ?? []) : (card.blocks ?? []);
  const drawn = splitBlocks(blocks);
  const does = (outcomes ?? []).filter((o) => o.if || card.options.length);
  // What to watch comes before what is drawn: with both, the drawings all wait below.
  const media = plainDecision && card.media?.length ? card.media : null;
  const context = card.action ? 'Al aprobarlo se hace enseguida y no se puede deshacer.' : card.proposal ? card.context : face.context;
  const evidence = media ? (
    <CardMediaView card={{ kind: 'decision', id: card.id }} media={media} height={mediaHeight(room)} />
  ) : isRule && !card.answer && signed != null ? (
    <RuleText text={signed} onText={onSigned} />
  ) : card.proposal ? (
    <Drawn>
      <BlockView block={card.proposal.block} />
    </Drawn>
  ) : card.action ? (
    card.context ? (
      <Text className="text-base leading-6 text-ink" selectable>
        {card.context}
      </Text>
    ) : null
  ) : drawn.first.length ? (
    <Drawn>
      <DecisionBlocks blocks={drawn.first} />
    </Drawn>
  ) : null;
  const below = media || isRule ? blocks : drawn.rest;

  const more = (
    <Pressable testID="card-more" accessibilityRole="button" onPress={onMore} className="min-h-11 flex-row items-center justify-center gap-1.5 self-center px-4 active:opacity-60">
      <Text className="text-[15px] font-semibold text-chat-accent">Saber más</Text>
      <Icon icon={CaretDown} size={14} color={c.chatAccentText} weight="bold" />
    </Pressable>
  );

  return (
    <View className="px-5 pb-4">
      <View
        testID="card-face"
        onLayout={(e) => onFace?.(e.nativeEvent.layout.height)}
        style={room ? { minHeight: room.height } : undefined}
      >
        <Text
          accessibilityRole="header"
          accessibilityActions={actions}
          onAccessibilityAction={onAction}
          className={`mt-3.5 font-display tracking-[-0.4px] text-ink ${card.question.length > LONG_QUESTION ? 'text-[23px] leading-[29px]' : 'text-[29px] leading-[34px]'}`}
          selectable
        >
          {card.question}
        </Text>
        {answered}

        <View className="mt-2 flex-row items-end gap-3">
          <View className="flex-1 pb-4">
            {context ? (
              <Text testID="context" className={`text-ink ${overFace(context, FACE_WORDS.context) ? 'text-base leading-[22px]' : 'text-[17px] leading-[23px]'}`} selectable>
                {context}
              </Text>
            ) : null}
            <Text testID="asker-line" className="mt-1.5 text-[14px] leading-[19px] text-muted">
              {asker.name}
              {due ? ', ' : null}
              {due ? (
                <Text testID="due" className={due.urgent ? 'font-semibold text-waiting' : undefined}>
                  {due.text.charAt(0).toLowerCase() + due.text.slice(1)}
                </Text>
              ) : null}
            </Text>
            {asked ? <Text className="mt-1 text-[14px] leading-[19px] text-muted">Ya le escribiste sobre esto</Text> : null}
          </View>
          {/* Looking over the card under it, which is drawn on top. */}
          <View style={evidence ? { marginBottom: -PEEK } : undefined}>
            <CardGhost ghost={asker.ghost} appearance={asker.appearance} boxRef={ghostRef} />
          </View>
        </View>

        {evidence ? (
          <View testID="card-evidence" className="rounded-[26px] bg-card px-[18px] pb-1 pt-4">
            {evidence}
            {more}
          </View>
        ) : (
          <View className="mt-1 self-start rounded-full bg-card">{more}</View>
        )}
      </View>

      <View testID="card-detail" className="pt-6">
        {(plainDecision || isRule) && face.more ? (
          <Text className="text-base leading-6 text-ink" selectable>
            {face.more}
          </Text>
        ) : null}

        {does.length ? (
          <View testID="outcomes" className="mt-5 gap-3 rounded-[22px] bg-card px-5 py-4">
            {does.map((o) => (
              <View key={o.option ?? o.answer}>
                <Text className="text-base font-semibold text-ink">{o.label}</Text>
                {o.if ? <Text className="mt-0.5 text-[15px] leading-5 text-muted">{o.if}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}

        {card.proposal ? (
          <View>
            <Text className="text-base leading-6 text-ink">
              Si lo añades, este widget se queda con los de {asker.name}, con lo que va viendo, y lo mantiene al día.
            </Text>
            <Pressable accessibilityRole="link" onPress={() => router.push(`/chat/${card.proposal!.agentId}?ver=widgets`)} hitSlop={8} className="mt-3 min-h-11 justify-center self-start">
              <Text className="text-base font-semibold text-ink">Ver los widgets de {asker.name}</Text>
            </Pressable>
          </View>
        ) : null}

        {below.length ? (
          <View className="mt-6">
            <DecisionBlocks blocks={below} />
          </View>
        ) : null}

        {card.quote ? (
          <View testID="quote" className="mt-5 rounded-r-xl border-l-4 border-mark bg-card px-4 py-3">
            <Text className="text-base italic leading-6 text-muted" selectable>
              {card.quote}
            </Text>
          </View>
        ) : null}

        {card.sources.length ? (
          <View className="mt-3 flex-row flex-wrap gap-2">
            {card.sources.map((s, i) => (
              <SourceChip key={`${s.text}-${i}`} source={s} />
            ))}
          </View>
        ) : null}

        {streak != null && streak > 0 && !isRule ? <Streak n={streak} agent={asker.name} /> : null}
        <CardOrigin card={card} />
      </View>
    </View>
  );
}

/** How much of the ghost is behind the evidence. */
const PEEK = 16;
/** Past twelve words or so, the question is a size smaller, so it doesn't push the evidence down. */
const LONG_QUESTION = 72;

/** What is left of the first view under the question and its context, so a video is seen whole without scrolling. */
const mediaHeight = (room?: Room | null) => (room ? Math.min(MEDIA_HEIGHT, Math.max(220, room.height - room.footer - 300)) : MEDIA_HEIGHT);

/** A block draws a card of its own, the colour of the one it is on: without its margins it is that card's content. */
function Drawn({ children }: { children: ReactNode }) {
  return <View className="-mx-4 -mb-2.5 -mt-3">{children}</View>;
}

/** The rule as it will be signed: to edit, or only to read for who can't sign it (FocusCard). */
function RuleText({ text, onText }: { text: string; onText?: (text: string) => void }) {
  if (!onText)
    return (
      <View>
        <Text className="mb-2 text-footnote font-semibold text-muted">La regla</Text>
        <Text testID="rule-read" className="text-base text-ink" selectable>
          {text}
        </Text>
      </View>
    );
  return (
    <View>
      <Text className="mb-2 text-footnote font-semibold text-muted">La regla que firmas</Text>
      <TextInput
        testID="rule-text"
        accessibilityLabel="Texto de la regla"
        multiline
        textAlignVertical="top"
        className="min-h-24 rounded-xl bg-sunk px-4 py-3 text-base text-ink"
        value={text}
        onChangeText={onText}
      />
      <Text className="mt-2 text-footnote text-muted">Se firma con estas palabras: cámbialas si hace falta.</Text>
    </View>
  );
}

const isUrl = (s: string) => /^https?:\/\//i.test(s);

function SourceChip({ source }: { source: DecisionSource }) {
  const link = source.link && isUrl(source.link) ? source.link : null;
  const body = (
    <Text className={`text-footnote ${link ? 'text-ink underline' : 'text-ink'}`} numberOfLines={1}>
      {source.text}
    </Text>
  );
  const cls = 'max-w-full rounded-full bg-card px-3 py-1.5';
  if (!link) return <View className={cls}>{body}</View>;
  return (
    <Pressable accessibilityRole="link" accessibilityHint="Abre la fuente" onPress={() => void Linking.openURL(link)} className={cls}>
      {body}
    </Pressable>
  );
}

/** OKs in a row for this kind of decision, toward the streak that lets the agent ask to do it alone. */
function Streak({ n, agent }: { n: number; agent: string }) {
  const shown = Math.min(n, AUTONOMY_STREAK);
  return (
    <View testID="streak" className="mt-6 flex-row items-center">
      <View className="flex-row gap-1" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: AUTONOMY_STREAK }, (_, i) => (
          <View key={i} className={`h-1.5 w-3 rounded-full ${i < shown ? 'bg-ok' : 'bg-line'}`} />
        ))}
      </View>
      <Text className="ml-3 flex-1 text-footnote text-muted">
        {shown} de {AUTONOMY_STREAK} OK seguidos sin corregir a {agent} en esto.
      </Text>
    </View>
  );
}
