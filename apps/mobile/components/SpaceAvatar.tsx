import type { MyOrganization } from '@ghostaff/shared';
import { Image, Text, View } from 'react-native';
import { Icon, User } from '@/components/icons';
import { usePhotoUrl } from '@/lib/avatars';
import { usePalette } from '@/lib/theme';

// A space at a glance (welcome-and-spaces.md): a person for your personal
// space; a company's logo, or the first letter of its name until it has one.

export function SpaceAvatar({ space, size = 28 }: { space: Pick<MyOrganization, 'name' | 'kind' | 'logoPath'>; size?: number }) {
  const c = usePalette();
  const url = usePhotoUrl(space.kind === 'company' ? space.logoPath : null);
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center overflow-hidden rounded-full bg-ink">
      {space.kind === 'personal' ? (
        <Icon icon={User} size={size * 0.55} color={c.surface} weight="bold" />
      ) : url ? (
        <Image source={{ uri: url }} style={{ width: size, height: size }} resizeMode="cover" accessibilityIgnoresInvertColors />
      ) : (
        <Text style={{ fontSize: size * 0.45 }} className="font-display text-surface">
          {space.name.trim()[0]?.toUpperCase() ?? '?'}
        </Text>
      )}
    </View>
  );
}
