import type { MyOrganization } from '@ghostaff/shared';
import { Image, Text, View } from 'react-native';
import { Icon, User } from '@/components/icons';
import { usePhoto } from '@/lib/avatars';
import { useProfile } from '@/lib/profile/ProfileContext';
import { usePalette } from '@/lib/theme';

// A space at a glance (welcome-and-spaces.md): your own photo for your personal
// space (a person until you have one); a company's logo, or the first letter of
// its name until it has one.

export function SpaceAvatar({ space, size = 28 }: { space: Pick<MyOrganization, 'name' | 'kind' | 'logoPath'>; size?: number }) {
  const c = usePalette();
  const { profile } = useProfile();
  const { url, failed } = usePhoto(space.kind === 'company' ? space.logoPath : profile?.avatarPath);
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center overflow-hidden rounded-full bg-ink">
      {url ? (
        <Image testID="space-photo" source={{ uri: url }} style={{ width: size, height: size }} resizeMode="cover" onError={failed} accessibilityIgnoresInvertColors />
      ) : space.kind === 'personal' ? (
        <Icon icon={User} size={size * 0.55} color={c.surface} weight="bold" />
      ) : (
        <Text style={{ fontSize: size * 0.45 }} className="font-display text-surface">
          {space.name.trim()[0]?.toUpperCase() ?? '?'}
        </Text>
      )}
    </View>
  );
}
