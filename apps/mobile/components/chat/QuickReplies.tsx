import { Pressable, Text, View } from 'react-native';
import { selection } from '@/lib/haptics';

/**
 * One-tap answers under Dirección's question (direccion-goes-after-you.md): a tap sends that text
 * as the person's message. Shown only under the chat's newest message, while they can still answer.
 */
export function QuickReplies({ options, onPick }: { options: string[]; onPick: (text: string) => void }) {
  return (
    <View testID="quick-replies" className="mt-2.5 flex-row flex-wrap gap-2" accessibilityRole="toolbar" accessibilityLabel="Respuestas rápidas">
      {options.map((o) => (
        <Pressable
          key={o}
          accessibilityRole="button"
          accessibilityLabel={`Contestar «${o}»`}
          onPress={() => {
            selection();
            onPick(o);
          }}
          className="min-h-11 justify-center rounded-full border border-line bg-surface px-4 active:opacity-60"
        >
          <Text className="text-[15px] text-ink">{o}</Text>
        </Pressable>
      ))}
    </View>
  );
}
