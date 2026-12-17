import { blockTitle, type Decision, type DecisionPart, type DecisionQuotePart, describeError, faceOf, type ProposalQuotePart, RULE_KIND } from '@ghostaff/shared';
import { router } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { CardMediaView } from '@/components/card/CardMedia';
import { ArrowsOutSimple, CheckCircle, Icon, Play } from '@/components/icons';
import { BlockView } from '@/components/photo/PhotoView';
import { Button, ErrorText } from '@/components/ui';
import { answersInChat, canTakeBack, type Choice, choicesOf } from '@/lib/deck';
import { answerSummary, dueLabel } from '@/lib/format';
import { success } from '@/lib/haptics';
import { useDecision } from '@/lib/hooks/useDecisions';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';
import { zoomFrom } from '@/lib/zoom';

// A decision in its agent's message (docs/plans/ongoing/decision-in-chat.md): the same row as the card in
// Decisiones, so answering here answers there. Open, it has what it takes to answer: the question, the short
// context, one picture and each answer with what it does. A tap on it grows it into the whole decision. A rule
// or a high-stakes one is answered only there, where it is signed or chosen with the pick hidden. Answered, it
// is one line.

/** The most decisions one message draws; the rest wait in Decisiones. */
export const MAX_IN_CHAT = 3;

/** A message's decisions: the first ones as cards, and the way to the others. */
export function DecisionsInChat({ parts, writing, onWords }: { parts: DecisionPart[]; writing: boolean; onWords?: (d: Decision) => void }) {
  const more = parts.length - MAX_IN_CHAT;
  return (
    <>
      {parts.slice(0, MAX_IN_CHAT).map((p) => (
        <DecisionInChat key={p.decisionId} part={p} writing={writing} onWords={onWords} />
      ))}
      {more > 0 ? (
        <Pressable testID="chat-decisions-more" accessibilityRole="link" onPress={() => router.navigate('/decisiones')} className="mt-1 min-h-11 justify-center self-start px-1 active:opacity-60">
          <Text className="text-[15px] font-semibold text-chat-accent">{more === 1 ? 'Ver la otra en Decisiones' : `Ver las otras ${more} en Decisiones`}</Text>
        </Pressable>
      ) : null}
    </>
  );
}

export function DecisionInChat({ part, writing, onWords }: { part: DecisionPart; writing: boolean; /** Answers it in the person's own words, in the chat's box. */ onWords?: (d: Decision) => void }) {
  const { decision, loading, error: loadError, answer, takeBack } = useDecision(part.decisionId);
  const { active } = useActiveOrg();
  const c = usePalette();
  const card = useRef<ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = () => zoomFrom(card.current, () => router.push({ pathname: '/decision/[id]', params: { id: part.decisionId, zoom: '1' } }));

  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await f();
      success();
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(null);
    }
  };
  const choose = (x: Choice) => run(keyOf(x), () => answer(x.option ? { option: x.option } : { answer: x.answer }));

  const me = active?.displayName ?? null;
  const question = decision?.question ?? part.question;

  if (decision?.answer || decision?.closedAt) {
    const said = decision.answer ? answerSummary(decision, me) : 'Cerrada sin respuesta';
    return (
      <View ref={card} collapsable={false} className="mt-2.5 rounded-2xl border border-line bg-surface">
        <View className="flex-row items-center">
          <Pressable
            testID="chat-decision-answered"
            accessibilityRole="button"
            accessibilityLabel={`${question} ${said}`}
            accessibilityHint="Abre la decisión entera"
            onPress={open}
            className="min-h-14 flex-1 flex-row items-center py-2.5 pl-3.5 pr-2 active:opacity-70"
          >
            <Icon icon={CheckCircle} size={20} color={c.muted} />
            <View className="ml-2.5 flex-1">
              <Text className="text-caption text-muted" numberOfLines={1}>
                {question}
              </Text>
              <Text className="text-[15px] font-semibold leading-5 text-ink" numberOfLines={4}>
                {said}
              </Text>
            </View>
          </Pressable>
          {canTakeBack(decision, me) ? (
            <Pressable
              testID="chat-decision-undo"
              accessibilityRole="button"
              accessibilityState={{ busy: !!busy }}
              onPress={busy ? undefined : () => void run('undo', takeBack)}
              className="min-h-11 min-w-11 items-center justify-center px-3.5 active:opacity-60"
            >
              {busy ? <ActivityIndicator size="small" color={c.muted} /> : <Text className="text-[15px] font-semibold text-chat-accent">Deshacer</Text>}
            </Pressable>
          ) : null}
        </View>
        {error ? (
          <View className="px-3.5 pb-3">
            <ErrorText>{error}</ErrorText>
          </View>
        ) : null}
      </View>
    );
  }

  const context = decision ? faceOf(decision).context : null;
  const due = decision?.dueOn ? dueLabel(decision.dueOn) : null;
  const choices = decision ? choicesOf(decision) : [];
  // In a column the pick of a yes-or-no goes first; options keep the agent's order.
  const column = decision && !decision.options.length ? [...choices].reverse() : choices;
  return (
    <View ref={card} collapsable={false} testID="chat-decision" className="mt-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <Pressable accessibilityRole="button" accessibilityHint="Abre la decisión entera" onPress={open} className="active:opacity-70">
        <View className="flex-row items-center">
          <Text className="flex-1 text-caption font-semibold text-muted">
            Decisión
            {due ? <Text className={due.urgent ? 'text-waiting' : ''}> · {due.text}</Text> : null}
          </Text>
          <Icon icon={ArrowsOutSimple} size={16} color={c.muted} />
        </View>
        <Text className="mt-1 font-display text-[18px] leading-[23px] text-ink">{question}</Text>
        {context ? (
          <Text testID="chat-decision-context" className="mt-1.5 text-[15px] leading-[21px] text-muted" numberOfLines={5}>
            {context}
          </Text>
        ) : null}
      </Pressable>
      {decision ? <Drawn decision={decision} onOpen={open} /> : null}
      {loading ? (
        <ActivityIndicator className="mt-3 self-start" />
      ) : !decision ? (
        <Text className="mt-2 text-footnote text-muted">{loadError ?? 'Ya no está abierta.'}</Text>
      ) : writing ? null : !answersInChat(decision) ? (
        <View className="mt-3">
          <Button label={decision.kind === RULE_KIND ? 'Revisar la regla' : 'Elegir'} size="small" onPress={open} />
        </View>
      ) : (
        <View className="mt-3 gap-2">
          {column.map((x) => (
            <Answer key={keyOf(x)} choice={x} busy={busy === keyOf(x)} disabled={!!busy} onPress={() => void choose(x)} />
          ))}
          {onWords ? (
            <Pressable testID="chat-decision-words" accessibilityRole="button" onPress={busy ? undefined : () => onWords(decision)} className="-mb-2 min-h-11 items-center justify-center active:opacity-60">
              <Text className="text-[15px] font-semibold text-muted">Responder con mis palabras</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      <ErrorText>{error}</ErrorText>
    </View>
  );
}

const keyOf = (c: Choice) => c.option ?? c.answer;

/** One answer: its words and, under them, what happens with it. The agent's pick is the bright one. */
function Answer({ choice, busy, disabled, onPress }: { choice: Choice; busy: boolean; disabled: boolean; onPress: () => void }) {
  const c = usePalette();
  return (
    <Pressable
      testID={`chat-choice-${keyOf(choice)}`}
      accessibilityRole="button"
      accessibilityLabel={choice.if ? `${choice.label}. ${choice.if}` : choice.label}
      accessibilityHint={choice.pick ? 'Es lo que te recomienda' : undefined}
      accessibilityState={{ disabled, busy }}
      onPress={disabled ? undefined : onPress}
      className={`min-h-[52px] flex-row items-center rounded-2xl px-4 py-2.5 ${choice.pick ? 'bg-accent' : 'border border-line bg-card'} ${disabled && !busy ? 'opacity-40' : 'active:opacity-70'}`}
    >
      <View className="flex-1">
        <Text className={`text-base font-semibold leading-[21px] ${choice.pick ? 'text-on-accent' : 'text-ink'}`}>{choice.label}</Text>
        {choice.if ? (
          <Text className={`mt-0.5 text-footnote leading-[18px] ${choice.pick ? 'text-on-accent opacity-75' : 'text-muted'}`} numberOfLines={3}>
            {choice.if}
          </Text>
        ) : null}
      </View>
      {busy ? <ActivityIndicator size="small" color={choice.pick ? c.onAccent : c.ink} /> : null}
    </Pressable>
  );
}

/** One thing to look at: its first picture, else a line for its video (played on the whole decision), else its first drawing. */
function Drawn({ decision, onOpen }: { decision: Decision; onOpen: () => void }) {
  const c = usePalette();
  const picture = decision.media?.find((m) => m.kind === 'image');
  if (picture) return <CardMediaView card={{ kind: 'decision', id: decision.id }} media={[picture]} height={180} />;
  if (decision.media?.length) {
    return (
      <Pressable testID="chat-decision-video" accessibilityRole="button" onPress={onOpen} className="mt-3 min-h-11 flex-row items-center rounded-xl bg-sunk px-3.5 active:opacity-70">
        <Icon icon={Play} size={16} color={c.ink} weight="fill" />
        <Text className="ml-2 text-[15px] font-semibold text-ink">Ver el vídeo</Text>
      </Pressable>
    );
  }
  const block = decision.blocks?.[0];
  if (!block) return null;
  return (
    <View testID="chat-decision-drawing" accessibilityLabel={blockTitle(block)} className="mt-3">
      <BlockView block={block} marked="la que te propone" />
    </View>
  );
}

/** The decision a person asked their agent about, above their words. */
export function DecisionQuote({ part, mine }: { part: DecisionQuotePart; mine?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Sobre la decisión: ${part.question}`}
      onPress={() => router.push(`/decision/${part.decisionId}`)}
      className={`mb-1.5 border-l-2 pl-2 ${mine ? 'border-mine-muted' : 'border-line'}`}
    >
      <Text className={`text-caption ${mine ? 'text-mine-muted' : 'text-muted'}`}>Sobre la decisión</Text>
      <Text className="text-footnote font-semibold text-ink" numberOfLines={2}>
        {part.question}
      </Text>
    </Pressable>
  );
}

/** The block an agent proposes for its photo, asked about above the person's words (card-screen.md, PR 2). */
export function ProposalQuote({ part, mine }: { part: ProposalQuotePart; mine?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Sobre su propuesta para la foto: ${part.title}`}
      onPress={() => router.push(`/decision/foto/${part.agentId}`)}
      className={`mb-1.5 border-l-2 pl-2 ${mine ? 'border-mine-muted' : 'border-line'}`}
    >
      <Text className={`text-caption ${mine ? 'text-mine-muted' : 'text-muted'}`}>Sobre su propuesta para la foto</Text>
      <Text className="text-footnote font-semibold text-ink" numberOfLines={2}>
        {part.title}
      </Text>
    </Pressable>
  );
}
