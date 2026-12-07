import { type Decision, messageText } from '@ghostaff/shared';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { PhotoView } from '@/components/photo/PhotoView';
import { firstLine, shortTime } from '@/lib/chat';
import { useCardOrigin } from '@/lib/hooks/useCardOrigin';
import { askerOf } from '@/lib/team';

/**
 * Below a card's answer, for whoever scrolls on (card-screen.md, PR 4): «Cómo surgió», the conversation the card
 * started in with «Ver en el chat» opening it at that message; for a photo proposal, the photo it would join;
 * and what the agent did lately.
 */
export function CardOrigin({ card }: { card: Pick<Decision, 'id' | 'origin' | 'agent' | 'proposal' | 'proposedBy'> }) {
  const { view, error, photo, runs } = useCardOrigin(card);
  const name = askerOf(card).name;
  const agentId = card.proposal?.agentId ?? card.agent?.id ?? null;

  return (
    <View testID="card-origin" className="mt-10">
      <Text accessibilityRole="header" className="mb-2 text-footnote font-semibold text-muted">
        Cómo surgió
      </Text>
      {view === undefined ? (
        <ActivityIndicator accessibilityLabel="Cargando de dónde viene" className="self-start" />
      ) : view ? (
        <View>
          <View className="gap-3">
            {view.messages.map((m) => {
              const text = firstLine(messageText(m.parts));
              return (
                <View key={m.id} testID={m.id === view.messageId ? 'origin-message' : undefined}>
                  <Text className="text-footnote text-muted">
                    <Text className="font-semibold text-ink">{m.authorName}</Text> · {shortTime(m.createdAt)}
                  </Text>
                  <Text className="mt-0.5 text-base leading-6 text-ink" numberOfLines={4}>
                    {text || (m.id === view.messageId ? 'Te lo pidió aquí.' : '…')}
                  </Text>
                </View>
              );
            })}
          </View>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/conversacion/[id]', params: { id: view.threadId, ...(view.messageId ? { m: view.messageId } : {}) } })}
            hitSlop={8}
            className="mt-4 min-h-11 justify-center self-start"
          >
            <Text className="text-base font-semibold text-ink">Ver en el chat</Text>
          </Pressable>
        </View>
      ) : (
        <View>
          <Text className="text-base leading-6 text-muted">
            {error
              ? `No hemos podido leer de dónde viene: ${error}`
              : card.origin
                ? `${name} lo pidió en una conversación que no ves.`
                : `${name} lo pidió mientras trabajaba por su cuenta, no en una conversación.`}
          </Text>
          {agentId && !card.origin ? (
            <Pressable accessibilityRole="link" onPress={() => router.push(`/chat/${agentId}`)} hitSlop={8} className="mt-3 min-h-11 justify-center self-start">
              <Text className="text-base font-semibold text-ink">Abrir el chat de {name}</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      {card.proposal ? (
        <View testID="origin-photo" className="mt-8">
          <Text className="mb-2 text-footnote font-semibold text-muted">Su ficha ahora</Text>
          {photo && photo.blocks.length ? (
            <PhotoView photo={{ ...photo, proposal: null }} agentName={name} />
          ) : (
            <Text className="text-base leading-6 text-muted">Aún no tiene ningún bloque: este sería el primero.</Text>
          )}
        </View>
      ) : null}

      {runs.length ? (
        <View testID="origin-lately" className="mt-8">
          <Text className="mb-2 text-footnote font-semibold text-muted">Últimamente</Text>
          <View className="gap-3">
            {runs.map((r) => (
              <View key={r.id}>
                <Text className="text-base leading-6 text-ink" numberOfLines={3}>
                  {firstLine(r.summary ?? '')}
                </Text>
                <Text className="mt-0.5 text-footnote text-muted">{shortTime(r.finishedAt ?? r.startedAt)}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
