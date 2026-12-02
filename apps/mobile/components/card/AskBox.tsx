import type { Decision } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { ChatsCircle, Icon } from '@/components/icons';
import { askHref } from '@/lib/deck';
import { askerOf } from '@/lib/team';
import { usePalette } from '@/lib/theme';

/**
 * «Pregúntale a <agente>…», drawn as the box you write in, above a card's answer (card-screen.md,
 * decision 2): it opens the chat where the agent answers, with the card at hand. Nothing when no
 * agent row asked.
 */
export function AskBox({ card }: { card: Pick<Decision, 'id' | 'question' | 'agent' | 'action' | 'proposal' | 'proposedBy'> }) {
  const c = usePalette();
  const href = askHref(card);
  if (!href) return null;
  const name = askerOf(card).name;
  return (
    <Pressable
      testID="ask-agent"
      accessibilityRole="button"
      accessibilityHint={`Abre el chat con ${name} para preguntarle por esto`}
      onPress={() => router.push(href)}
      className="min-h-11 flex-row items-center rounded-full border border-line bg-card px-4 py-2.5 active:opacity-70"
    >
      <Icon icon={ChatsCircle} size={20} color={c.muted} />
      <View className="ml-2 flex-1">
        <Text className="text-base text-muted">Pregúntale a {name}…</Text>
      </View>
    </Pressable>
  );
}
