import type { Decision } from '@ghostaff/shared';
import { Image, Text, View } from 'react-native';
import { GHOSTS, askerOf } from '@/lib/team';

/** Who asks, and a line under the name (what kind of card, when): on top of every card's screen. */
export function CardHeader({ card, line }: { card: Pick<Decision, 'proposedBy' | 'agent'>; line: string }) {
  const asker = askerOf(card);
  return (
    <View className="flex-row items-center">
      <Image testID="agent-ghost" source={GHOSTS[asker.ghost].picture} style={{ width: 56, height: 56 }} resizeMode="contain" accessibilityIgnoresInvertColors />
      <View className="ml-3 flex-1">
        <Text className="text-base font-semibold text-ink">{asker.name}</Text>
        <Text className="text-footnote text-muted">{line}</Text>
      </View>
    </View>
  );
}
