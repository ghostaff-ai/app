import { Pressable, Text } from 'react-native';
import { CaretRight, Icon, type IconComponent } from '@/components/icons';
import { usePalette } from '@/lib/theme';

/**
 * At the foot of one side of an agent's screen on a phone, what waits on the other (agent-photo.md, PR 5): in the
 * chat, the widget it proposes, gone once answered; among the widgets, what it has just said in the chat. A tap goes there.
 */
export function OtherSideBar({ testID, icon, lead, text, hint, onPress }: { testID: string; icon: IconComponent; lead: string; text: string; hint: string; onPress: () => void }) {
  const c = usePalette();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${lead}: ${text}`}
      accessibilityHint={hint}
      onPress={onPress}
      className="mx-3 mb-2 min-h-12 flex-row items-center rounded-2xl bg-card px-4 py-2 active:opacity-70"
    >
      <Icon icon={icon} size={20} />
      <Text className="mx-3 flex-1 text-footnote text-ink" numberOfLines={2}>
        <Text className="font-semibold">{lead}: </Text>
        {text}
      </Text>
      <Icon icon={CaretRight} size={16} color={c.muted} />
    </Pressable>
  );
}
