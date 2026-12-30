import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { AnswerButton as Answer } from '@/lib/deck';
import { usePalette } from '@/lib/theme';

/**
 * An answer to a card, as wide as the screen: its words and, under them, what happens with it, so nothing says the
 * options twice (decision-card-colours.md). `folded` leaves only its words, while the person reads on or writes.
 */
export function AnswerButton({
  answer,
  folded = false,
  busy,
  disabled,
  hint,
  testID = `choice-${answer.key}`,
  onPress,
}: {
  answer: Pick<Answer, 'key' | 'label' | 'if' | 'primary'>;
  folded?: boolean;
  busy: boolean;
  disabled: boolean;
  hint?: string;
  testID?: string;
  onPress: () => void;
}) {
  const c = usePalette();
  const words = answer.primary ? 'text-on-accent' : 'text-ink';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={answer.if ? `${answer.label}. ${answer.if}` : answer.label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, busy }}
      onPress={disabled ? undefined : onPress}
      className={`flex-row items-center rounded-[22px] px-5 ${folded ? 'min-h-[52px] py-2' : 'min-h-[68px] py-[11px]'} ${answer.primary ? 'bg-accent' : 'bg-raised'} ${disabled && !busy ? 'opacity-40' : 'active:opacity-70'}`}
    >
      <View className="flex-1">
        <Text className={`font-display text-[18px] leading-[23px] ${words}`} numberOfLines={folded ? 1 : 3}>
          {answer.label}
        </Text>
        {answer.if && !folded ? <Text className={`mt-0.5 text-[14px] leading-[19px] ${answer.primary ? 'text-on-accent' : 'text-muted'}`}>{answer.if}</Text> : null}
      </View>
      {busy ? <ActivityIndicator className="ml-3" color={answer.primary ? c.onAccent : c.ink} /> : null}
    </Pressable>
  );
}
