import { type Decision, type DecisionSource, faceOf, RULE_KIND } from '@ghostaff/shared';
import { AUTONOMY_STREAK } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { type AccessibilityActionEvent, type AccessibilityActionInfo, Linking, Pressable, Text, TextInput, View } from 'react-native';
import { CardMediaView, MEDIA_HEIGHT } from '@/components/card/CardMedia';
import { CardOrigin } from '@/components/card/CardOrigin';
import { CARD_GHOST_BOX, GlowingGhost } from '@/components/ghost/GlowingGhost';
import { BlockView } from '@/components/photo/PhotoView';
import { DecisionBlocks } from '@/components/decision/DecisionBlocks';
import { choicesOf, pickLabel } from '@/lib/deck';
import { dueLabel } from '@/lib/format';
import type { Room } from '@/lib/room';
import { askerOf } from '@/lib/team';

// A card in one scroll with two layers (card-media.md, Álvaro 2026-12-12). The first view is what it takes to
// answer, in few words: who asks at the left of the question, the short context, what to watch and what each answer
// does. The pick has no line of its own: its button is the bright one (Álvaro, 2026-12-14).
// It fills the screen, so the rest, under the buttons' «Saber más» (FocusCard), shows only to who scrolls: the whole
// explanation, the drawings, the quote and its sources, and «Cómo surgió». A context too long for the first view is
// under it too (faceOf). The same body in the deck and on the card's own screen (decision/[id], decision/accion/[id], decision/foto/[agentId]).

export function CardBody({
  card,
  asked,
  signed,
  onSigned,
  streak,
  answered,
  actions,
  onAction,
  ghostRef,
  room,
  onFace,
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
  /** The deck's gestures, as a screen reader's actions on the question. */
  actions?: AccessibilityActionInfo[];
  onAction?: (e: AccessibilityActionEvent) => void;
  /** The ghost on top, for the deck to fold an answered card into (DecisionDeck). */
  ghostRef?: Ref<ComponentRef<typeof View>>;
  /** What the first view fills: everything past it waits under the fold. */
  room?: Room | null;
  /** The first view's height: where what is under the fold starts, for «Saber más». */
  onFace?: (height: number) => void;
}) {
  const face = faceOf(card);
  const asker = askerOf(card);
  const isRule = card.kind === RULE_KIND;
  const due = card.dueOn && !card.answer ? dueLabel(card.dueOn) : null;
  const choices = choicesOf(card);
  const hasOptions = card.options.length > 0;
  const plainDecision = !card.action && !card.proposal && !isRule;
  // «Sí» says yes to the agent's pick: what that is, when it isn't a plain yes, goes with what the yes does.
  const yesMeans = plainDecision && !card.toDo && !hasOptions && !card.highStakes && !/^(ok|s[ií])\.?$/i.test(pickLabel(card)) ? pickLabel(card) : null;

  return (
    <View className="px-6 pb-4">
      <View
        testID="card-face"
        onLayout={(e) => onFace?.(e.nativeEvent.layout.height)}
        style={room ? { minHeight: room.height, paddingBottom: room.footer } : undefined}
      >
        <View className="flex-row items-center gap-4">
          <View className="items-center" style={{ width: CARD_GHOST_BOX }}>
            <GlowingGhost ghost={asker.ghost} appearance={asker.appearance} size={CARD_GHOST_BOX} boxRef={ghostRef} />
            <Text testID="asker-line" numberOfLines={2} className="mt-0.5 text-center text-footnote font-semibold text-ink">
              {asker.name}
            </Text>
          </View>
          <View className="flex-1">
            <Text
              accessibilityRole="header"
              accessibilityActions={actions}
              onAccessibilityAction={onAction}
              className="font-display text-[22px] leading-[28px] tracking-[-0.3px] text-ink"
              selectable
            >
              {card.question}
            </Text>
            {due ? (
              <Text testID="due" className={`mt-1.5 text-footnote font-semibold ${due.urgent ? 'text-waiting' : 'text-muted'}`}>
                {due.text}
              </Text>
            ) : null}
          </View>
        </View>
        {answered}

        {card.highStakes ? (
          <Text testID="pick-line" className="mt-4 text-[15px] leading-[22px] text-ink">
            Importante: elige tú primero, y luego verás qué recomendaba {asker.name}.
          </Text>
        ) : null}
        {asked ? <Text className="mt-3 text-footnote text-muted">Ya le escribiste a {asker.name} sobre esto</Text> : null}

        {(plainDecision || isRule) && face.context ? (
          <Text testID="context" className="mt-6 text-base leading-6 text-ink" selectable>
            {face.context}
          </Text>
        ) : null}

        {card.media?.length && plainDecision ? <CardMediaView card={{ kind: 'decision', id: card.id }} media={card.media} height={mediaHeight(room)} /> : null}

        {card.toDo && card.ifYes ? (
          <View className="mt-6 flex-row gap-2.5">
            <Outcome title="Cuando esté hecho" body={card.ifYes} />
          </View>
        ) : !card.toDo && !hasOptions && (card.ifYes || card.ifNo || yesMeans) ? (
          <View className="mt-6 flex-row gap-2.5">
            <Outcome title={isRule ? 'Si la firmas' : 'Con el sí'} lead={yesMeans} body={card.ifYes} />
            <Outcome title="Con el no" body={card.ifNo} />
          </View>
        ) : null}

        {hasOptions ? (
          <View testID="options" className="mt-6 gap-2.5">
            {choices.map((c) => (
              <View key={c.option ?? c.answer} className="rounded-[18px] bg-card p-4">
                <Text className="text-[15px] font-semibold text-ink">{c.label}</Text>
                {c.if ? <Text className="mt-1 text-footnote leading-5 text-muted">{c.if}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}

        {card.proposal ? (
          <View className="mt-6">
            <BlockView block={card.proposal.block} />
            {card.context ? (
              <Text className="mt-2 text-base leading-6 text-ink" selectable>
                {card.context}
              </Text>
            ) : null}
            <Text className="mt-3 text-footnote leading-5 text-muted">
              Si lo añades, este widget se queda con los de {asker.name}, con lo que va viendo, y lo mantiene al día.
            </Text>
            <Pressable accessibilityRole="link" onPress={() => router.push(`/chat/${card.proposal!.agentId}?ver=widgets`)} hitSlop={8} className="mt-3 min-h-11 justify-center self-start">
              <Text className="text-base font-semibold text-ink">Ver los widgets de {asker.name}</Text>
            </Pressable>
          </View>
        ) : null}

        {card.action ? (
          <View className="mt-6">
            {card.context ? (
              <Text className="rounded-[18px] bg-card p-4 text-base leading-6 text-ink" selectable>
                {card.context}
              </Text>
            ) : null}
            <Text className="mt-3 text-footnote text-muted">Al aprobarlo se hace enseguida y no se puede deshacer.</Text>
          </View>
        ) : null}

        {isRule && !card.answer && !onSigned && signed ? (
          // Read by who can't sign it (FocusCard).
          <View className="mt-6">
            <Text className="mb-2 text-footnote font-semibold text-ink">La regla</Text>
            <Text testID="rule-read" className="rounded-xl border border-raised bg-card px-4 py-3 text-base text-ink" selectable>
              {signed}
            </Text>
          </View>
        ) : null}

        {isRule && !card.answer && onSigned ? (
          <View className="mt-6">
            <Text className="mb-2 text-footnote font-semibold text-ink">La regla que firmas</Text>
            <TextInput
              testID="rule-text"
              accessibilityLabel="Texto de la regla"
              multiline
              textAlignVertical="top"
              className="min-h-24 rounded-xl border border-raised bg-card px-4 py-3 text-base text-ink"
              value={signed ?? ''}
              onChangeText={onSigned}
            />
            <Text className="mt-2 text-footnote text-muted">Se firma con estas palabras: cámbialas si hace falta.</Text>
          </View>
        ) : null}
      </View>

      <View testID="card-detail" className="pt-6">
        {(plainDecision || isRule) && face.more ? (
          <Text className="text-base leading-6 text-ink" selectable>
            {face.more}
          </Text>
        ) : null}

        {card.blocks?.length ? <DecisionBlocks blocks={card.blocks} /> : null}

        {card.quote ? (
          <View testID="quote" className="mt-5 rounded-r-xl border-l-4 border-raised bg-card px-4 py-3">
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

/** What is left of the first view under the question and its context, so a video is seen whole without scrolling. */
const mediaHeight = (room?: Room | null) => (room ? Math.min(MEDIA_HEIGHT, Math.max(300, room.height - room.footer - 320)) : MEDIA_HEIGHT);

/** What an answer does. `lead`: what the yes says yes to, before it. */
function Outcome({ title, lead, body }: { title: string; lead?: string | null; body: string | null }) {
  return (
    <View className="flex-1 rounded-[18px] bg-card p-3.5">
      <Text className="text-footnote text-muted">{title}</Text>
      {lead ? <Text className="mt-1 text-[15px] font-semibold leading-5 text-ink">{lead}</Text> : null}
      {body || !lead ? <Text className="mt-1 text-[15px] leading-5 text-ink">{body ?? '—'}</Text> : null}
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
  const cls = 'max-w-full rounded-full bg-sunk px-3 py-1.5';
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
          <View key={i} className={`h-1.5 w-3 rounded-full ${i < shown ? 'bg-ok' : 'bg-raised'}`} />
        ))}
      </View>
      <Text className="ml-3 flex-1 text-footnote text-muted">
        {shown} de {AUTONOMY_STREAK} OK seguidos sin corregir a {agent} en esto.
      </Text>
    </View>
  );
}
