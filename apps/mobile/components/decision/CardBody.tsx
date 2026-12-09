import { type Decision, type DecisionSource, RULE_KIND } from '@ghostaff/shared';
import { AUTONOMY_STREAK } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { type AccessibilityActionEvent, type AccessibilityActionInfo, Image, Linking, Pressable, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { CardOrigin } from '@/components/card/CardOrigin';
import { PhotoBlockView } from '@/components/photo/PhotoView';
import { DecisionBlocks } from '@/components/decision/DecisionBlocks';
import { choicesOf, pickLabel } from '@/lib/deck';
import { dueLabel, shortDate } from '@/lib/format';
import { GHOSTS, askerOf } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// Everything about a card, open, in one scroll (empresa-equipo-decision.md, decision 6; version C):
// the agent's ghost glowing on top, who asks, the question, the line with its pick, what happens with
// each answer, the context, the quote and its sources, the options, the block a photo proposal adds or
// what an action will do, a rule's text to sign, and «Cómo surgió». No fold and no «Ver más»: the same
// body in the deck and on the card's own screen (decision/[id], decision/accion/[id], decision/foto/[agentId]).

/** Who asks, as the line under the ghost says it. */
function asksLine(card: Decision): string {
  if (card.proposal) return 'propone para su foto';
  if (card.action) return 'pide tu OK';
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
}) {
  const asker = askerOf(card);
  const isRule = card.kind === RULE_KIND;
  const due = card.dueOn && !card.answer ? dueLabel(card.dueOn) : null;
  const choices = choicesOf(card);
  const hasOptions = card.options.length > 0;
  const plainDecision = !card.action && !card.proposal && !isRule;
  const where = position ? `${position.i} de ${position.n}` : shortDate(card.createdOn);

  return (
    <View className="px-6 pb-4">
      <View className="items-center">
        <Glowing ghost={GHOSTS[asker.ghost].picture} />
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
      ) : plainDecision && (card.recommendation || card.recommendedOption) ? (
        <Text testID="pick-line" className="mt-3 text-center text-[15px] leading-[22px] text-muted">
          Te recomiendo <Text className="font-semibold text-ink">{pickLabel(card)}</Text>
        </Text>
      ) : null}
      {asked ? <Text className="mt-1 text-center text-footnote text-muted">Ya le escribiste a {asker.name} sobre esto</Text> : null}

      {!hasOptions && (card.ifYes || card.ifNo) ? (
        <View className="mt-6 flex-row gap-2.5">
          <Outcome title={isRule ? 'Si la firmas' : 'Con el sí'} body={card.ifYes} />
          <Outcome title="Con el no" body={card.ifNo} />
        </View>
      ) : null}

      {plainDecision || isRule ? (
        card.context ? (
          <Text testID="context" className="mt-6 text-base leading-6 text-ink" selectable>
            {card.context}
          </Text>
        ) : null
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
          <PhotoBlockView block={card.proposal.block} />
          {card.context ? (
            <Text className="mt-2 text-base leading-6 text-ink" selectable>
              {card.context}
            </Text>
          ) : null}
          <Text className="mt-3 text-footnote leading-5 text-muted">
            Si lo añades, este bloque se queda en la ficha de {asker.name}, con lo que va viendo, y lo mantiene al día.
          </Text>
          <Pressable accessibilityRole="link" onPress={() => router.push(`/agente/${card.proposal!.agentId}`)} hitSlop={8} className="mt-3 min-h-11 justify-center self-start">
            <Text className="text-base font-semibold text-ink">Ver la ficha de {asker.name}</Text>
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

      {streak != null && streak > 0 && !isRule ? <Streak n={streak} agent={asker.name} /> : null}
      <CardOrigin card={card} />
    </View>
  );
}

/** The agent's ghost, glowing on the dark (version C). */
function Glowing({ ghost }: { ghost: Parameters<typeof Image>[0]['source'] }) {
  const c = usePalette();
  return (
    <View style={{ width: 112, height: 112 }} className="items-center justify-center">
      <Svg width={112} height={112} style={{ position: 'absolute' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={c.chatAccent} stopOpacity={0.45} />
            <Stop offset="1" stopColor={c.chatAccent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={56} cy={56} r={56} fill="url(#glow)" />
      </Svg>
      <Image testID="agent-ghost" source={ghost} style={{ width: 88, height: 88 }} resizeMode="contain" accessibilityIgnoresInvertColors />
    </View>
  );
}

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
