import { Image, Text, View } from 'react-native';
import { useAvatars, usePhoto } from '@/lib/avatars';
import { personColour } from '@/lib/chat';

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

/** A person's face: their profile photo, or their initials on their colour until they set one. */
export function Avatar({ name, id, size = 28, path }: { name: string; id: string; size?: number; path?: string | null }) {
  const { pathOf } = useAvatars();
  const { url, failed } = usePhoto(path ?? pathOf(id));
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: personColour(id) }}
      className="items-center justify-center overflow-hidden"
    >
      {url ? (
        <Image testID="avatar-photo" source={{ uri: url }} style={{ width: size, height: size }} resizeMode="cover" onError={failed} />
      ) : (
        <Text style={{ fontSize: size * 0.4 }} className="font-semibold text-white">
          {initials(name)}
        </Text>
      )}
    </View>
  );
}
