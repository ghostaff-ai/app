import { type Decision, type DecisionSource, faceOf, RULE_KIND } from '@ghostaff/shared';
import { AUTONOMY_STREAK } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { type ComponentRef, type ReactNode, type Ref, useRef } from 'react';
import { type AccessibilityActionEvent, type AccessibilityActionInfo, Linking, Pressable, Text, TextInput, View } from 'react-native';
import { CardMediaView, MEDIA_HEIGHT } from '@/components/card/CardMedia';
import { CardOrigin } from '@/components/card/CardOrigin';
import { CaretDown, Icon } from '@/components/icons';
import { GlowingGhost } from '@/components/ghost/GlowingGhost';
import { BlockView } from '@/components/photo/PhotoView';
import { DecisionBlocks } from '@/components/decision/DecisionBlocks';
import { choicesOf, pickLabel } from '@/lib/deck';
import { dueLabel, shortDate } from '@/lib/format';
import type { Room } from '@/lib/room';
import { askerOf } from '@/lib/team';
import { DARK } from '@/lib/theme';

// A card in one scroll with two layers (card-media.md, Álvaro 2026-12-12). The first view is what it takes to
// answer, in few words: who asks, the question, the pick, the short context, what to watch and what each answer does.
// It fills the screen, so the rest, under «Saber más», shows only to who scrolls: the whole explanation, the
// drawings, the quote and its sources, and «Cómo surgió». A context too long for the first view is under it too
// (faceOf). The same body in the deck and on the card's own screen (decision/[id], decision/accion/[id], decision/foto/[agentId]).

/** Who asks, as the line under the ghost says it. */
function asksLine(card: Decision): string {
  if (card.proposal) return 'propone para su foto';
  if (card.action) return 'pide tu OK';
  if (card.toDo) return 'te pide';
  return card.kind === RULE_KIND ? 'propone una regla' : 'te pregunta';
}

export function CardBody({
  card,
  position,
  asked,
  signed,
  onSigned,
  streak,
  answered,
  actions,
  onAction,
  ghostRef,
  room,
  onMore,
}: {
  card: Decision;
  /** Its place in today's queue, in the deck: «1 de 4». Elsewhere the line says when it was asked. */
  position?: { i: number; n: number };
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
  /** «Saber más»: scrolls to what is under the fold, which starts at `y`. */
  onMore?: (y: number) => void;
}) {
  const faceHeight = useRef(0);
  const face = faceOf(card);
  const asker = askerOf(card);
  const isRule = card.kind === RULE_KIND;
  const due = card.dueOn && !card.answer ? dueLabel(card.dueOn) : null;
  const choices = choicesOf(card);
  const hasOptions = card.options.length > 0;
  const plainDecision = !card.action && !card.proposal && !isRule;
  const where = position ? `${position.i} de ${position.n}` : shortDate(card.createdOn);

  return (
    <View className="px-6 pb-4">
      <View
        testID="card-face"
        onLayout={(e) => {
          faceHeight.current = e.nativeEvent.layout.height;
        }}
        style={room ? { minHeight: room.height, paddingBottom: room.footer } : undefined}
      >
        <View className="items-center">
          <GlowingGhost ghost={asker.ghost} boxRef={ghostRef} />
          <Text testID="asker-line" className="mt-1.5 text-center text-footnote text-muted">
            <Text className="font-semibold text-ink">{asker.name}</Text> {asksLine(card)} · {where}
          </Text>
          {due ? (
            <Text testID="due" className={`mt-1 text-footnote font-semibold ${due.urgent ? 'text-waiting' : 'text-muted'}`}>
              {due.text}
            </Text>
          ) : null}
        </View>

        <Text
          accessibilityRole="header"
          accessibilityActions={actions}
          onAccessibilityAction={onAction}
          className="mt-4 text-center font-display text-[28px] leading-[34px] tracking-[-0.4px] text-ink" selectable>
          {card.question}
        </Text>
        {answered}

        {card.highStakes ? (
          <Text testID="pick-line" className="mt-3 text-center text-[15px] leading-[22px] text-ink">
            Importante: elige tú primero, y luego verás qué recomendaba {asker.name}.
          </Text>
        ) : plainDecision && !card.toDo && (card.recommendation || card.recommendedOption) ? (
          <Text testID="pick-line" className="mt-3 text-center text-[15px] leading-[22px] text-muted">
            Te recomiendo <Text className="font-semibold text-ink">{pickLabel(card)}</Text>
          </Text>
        ) : null}
        {asked ? <Text className="mt-1 text-center text-footnote text-muted">Ya le escribiste a {asker.name} sobre esto</Text> : null}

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
        ) : !card.toDo && !hasOptions && (card.ifYes || card.ifNo) ? (
          <View className="mt-6 flex-row gap-2.5">
            <Outcome title={isRule ? 'Si la firmas' : 'Con el sí'} body={card.ifYes} />
            <Outcome title="Con el no" body={card.ifNo} />
          </View>
        ) : null}

        {hasOptions ? (
          <View testID="options" className="mt-6 gap-2.5">
            {choices.map((c) => (
              <View key={c.option ?? c.answer} className="rounded-[18px] bg-card p-4">
                <Text className="text-[15px] font-semibold text-ink">
                  {c.label}
                  {c.pick && !card.highStakes ? <Text className="font-normal text-muted"> · te lo recomiendo</Text> : null}
                </Text>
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
              Si lo añades, este bloque se queda en «Metas y datos» de {asker.name}, con lo que va viendo, y lo mantiene al día.
            </Text>
            <Pressable accessibilityRole="link" onPress={() => router.push(`/agente/${card.proposal!.agentId}`)} hitSlop={8} className="mt-3 min-h-11 justify-center self-start">
              <Text className="text-base font-semibold text-ink">Ver cómo va {asker.name}</Text>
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

        <View className="mt-auto items-center pt-6">
          <Pressable testID="card-more" accessibilityRole="button" onPress={() => onMore?.(faceHeight.current)} hitSlop={8} className="min-h-11 flex-row items-center gap-1.5 active:opacity-60">
            <Text className="text-footnote font-semibold text-muted">Saber más</Text>
            <Icon icon={CaretDown} size={14} color={DARK.muted} weight="bold" />
          </Pressable>
        </View>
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

/** The agent's ghost, glowing on the dark (version C). */
function Outcome({ title, body }: { title: string; body: string | null }) {
  return (
    <View className="flex-1 rounded-[18px] bg-card p-3.5">
      <Text className="text-footnote text-muted">{title}</Text>
      <Text className="mt-1 text-[15px] leading-5 text-ink">{body ?? '—'}</Text>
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
