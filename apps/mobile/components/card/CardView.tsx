import { describeError } from '@ghostaff/shared';
import type { Decision } from '@ghostaff/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { AskBox } from '@/components/card/AskBox';
import { CardHeader } from '@/components/card/CardHeader';
import { CardOrigin } from '@/components/card/CardOrigin';
import { PhotoBlockView } from '@/components/photo/PhotoView';
import { Button, ErrorText, Loading, Notice } from '@/components/ui';
import { ActionFailed, answerCard } from '@/lib/answerCard';
import { shortDate } from '@/lib/format';
import { success } from '@/lib/haptics';
import { useEngine } from '@/lib/hooks/useConnections';
import { type CardKind, inboxChanged, useCard } from '@/lib/hooks/useDecisions';
import { KeyboardForm } from '@/lib/keyboard';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { askerOf } from '@/lib/team';
import { askToReply, writeAboutCard } from '@/lib/writeAboutCard';

// An agent's action waiting for an OK, or a block an agent proposes for its photo, on a screen of
// its own laid out like a decision's (card-screen.md, PR 1): who asks, the question, everything
// that explains it, a box to write to the agent above the answer (PR 3), and the answer. Both run at once once answered
// and can't be taken back, so the screen goes back to where it was opened from.

export function CardView({ kind, id }: { kind: CardKind; id: string | undefined }) {
  const { active } = useActiveOrg();
  const { card, error } = useCard(active?.id ?? null, kind, id);
  if (card === undefined) return error ? <Notice title="No hemos podido abrirla" body={error} /> : <Loading />;
  if (card === null) return <Notice title="Ya no está pendiente" body="Se respondió desde otro sitio, o ya no hace falta." />;
  return <Card card={card} />;
}

function Card({ card }: { card: Decision }) {
  const engine = useEngine();
  const [busy, setBusy] = useState<'ok' | 'no' | null>(null);
  // Words for the agent: sent from the box, or with the answer (they go first, while the card is still there to quote).
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An approved action that ran and failed no longer waits: what went wrong stays, the buttons go.
  const [over, setOver] = useState(false);
  const name = askerOf(card).name;
  const proposal = card.proposal;

  const answer = async (kind: 'ok' | 'no') => {
    setBusy(kind);
    setError(null);
    // Posted first, while the card is still there to quote; the agent is asked to answer once the answer is in.
    let posted: string | null = null;
    try {
      if (text.trim()) {
        posted = (await writeAboutCard(engine, card, text.trim(), { reply: false })).threadId;
        setText('');
      }
      await answerCard(engine, card, kind);
      if (posted) askToReply(engine, posted);
      success();
      inboxChanged();
      router.back();
    } catch (e) {
      // The words are in the chat already: the agent answers them, whatever became of the answer.
      if (posted) askToReply(engine, posted);
      if (e instanceof ActionFailed) {
        setOver(true);
        inboxChanged();
      }
      setError(e instanceof ActionFailed ? e.message : describeError(e).text);
      setBusy(null);
    }
  };

  return (
    <View className="flex-1 bg-surface">
      <KeyboardForm
        footer={
          <View className="gap-3 px-5 pt-3">
            <AskBox card={card} text={text} onText={setText} disabled={!!busy} onBusy={setSending} />
            {text.trim() && !over ? (
              <Text testID="note-hint" className="text-footnote text-muted">
                Envíaselo, o responde abajo y se lo lleva junto con tu respuesta.
              </Text>
            ) : null}
            <ErrorText>{error}</ErrorText>
            {over ? null : (
              <View className="flex-row gap-3">
                <View className="flex-1">
                  <Button testID="card-no" label={proposal ? 'Ahora no' : 'No'} variant="secondary" busy={busy === 'no'} disabled={!!busy || sending} onPress={() => void answer('no')} />
                </View>
                <View className="flex-1">
                  <Button testID="card-ok" label={proposal ? 'Añadir' : 'Aprobar'} busy={busy === 'ok'} disabled={!!busy || sending} onPress={() => void answer('ok')} />
                </View>
              </View>
            )}
          </View>
        }
      >
        <View className="px-5 pb-10 pt-2">
          <CardHeader card={card} line={`${proposal ? 'Propone para su foto' : 'Pide tu OK'} · ${shortDate(card.createdOn)}`} />
          <Text accessibilityRole="header" className="mt-4 font-display text-[26px] leading-8 tracking-[-0.4px] text-ink">
            {card.question}
          </Text>

          {proposal ? (
            <View className="mt-4">
              <PhotoBlockView block={proposal.block} />
              {card.context ? <Text className="mt-3 text-base leading-6 text-ink" selectable>{card.context}</Text> : null}
              <Text className="mt-3 text-footnote leading-5 text-muted">
                Si lo añades, este bloque se queda en la ficha de {name}, con lo que va viendo, y lo mantiene al día.
              </Text>
              <Pressable accessibilityRole="link" onPress={() => router.push(`/agente/${proposal.agentId}`)} hitSlop={8} className="mt-4 self-start">
                <Text className="text-base font-semibold text-ink">Ver la ficha de {name}</Text>
              </Pressable>
            </View>
          ) : (
            <View className="mt-4">
              {card.context ? (
                <Text className="rounded-2xl bg-card p-4 text-base leading-6 text-ink" selectable>
                  {card.context}
                </Text>
              ) : null}
              <Text className="mt-3 text-footnote text-muted">Al aprobarlo se hace enseguida y no se puede deshacer.</Text>
            </View>
          )}
          <CardOrigin card={card} />
        </View>
      </KeyboardForm>
    </View>
  );
}
