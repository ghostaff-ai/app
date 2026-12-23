import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { Announced } from '@/components/ui';
import { CAMERA_DENIED } from '@/lib/hooks/useMessageActions';

/**
 * A chat's error line, above the box. A refused camera gets «Abrir ajustes»
 * beside it on a phone (Android stops asking after the second «No permitir»,
 * iOS after the first), so turning it on is one tap away.
 */
export function ChatError({ text }: { text: string | null }) {
  if (!text) return null;
  const settings = text === CAMERA_DENIED && Platform.OS !== 'web';
  return (
    <View className="mx-2 mb-1 flex-row flex-wrap items-center gap-x-3 self-start rounded-2xl bg-card px-3 py-1.5">
      <Announced className="text-footnote text-no">{text}</Announced>
      {settings ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Abrir ajustes" onPress={() => void Linking.openSettings()} hitSlop={8} className="active:opacity-70">
          <Text className="text-footnote text-ink underline">Abrir ajustes</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
