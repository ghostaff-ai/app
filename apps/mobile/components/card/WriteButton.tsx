import { Pressable, View } from 'react-native';
import { Icon, PencilSimple } from '@/components/icons';
import { usePalette } from '@/lib/theme';

/**
 * The round button between a card's answers: it opens the box to write to the agent, and closes it. The box has
 * the mic (CardMic.tsx). A dot says the closed box holds words.
 */
export function WriteButton({ label, open, hasWords, onPress }: { label: string; open: boolean; hasWords: boolean; onPress: () => void }) {
  const c = usePalette();
  return (
    <Pressable
      testID="card-write"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      className={`h-14 w-14 items-center justify-center rounded-full active:opacity-70 ${open ? 'bg-raised' : 'bg-sunk'}`}
    >
      <Icon icon={PencilSimple} size={24} color={c.ink} />
      {hasWords && !open ? <View className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full bg-chat-accent" /> : null}
    </Pressable>
  );
}
