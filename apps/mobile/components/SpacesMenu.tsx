import { router } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/chat/Message';
import { CaretDown, Icon, User } from '@/components/icons';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { SpacesList } from '@/components/SpacesList';
import { ListRow, ListSection, RowIcon } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useProfile } from '@/lib/profile/ProfileContext';
import { useColorVars, usePalette } from '@/lib/theme';

// Where you are and who you are (empresa-sections.md, decision 3): the space's logo at the top right of
// every main screen opens a menu with your spaces, one tap to switch where you stand, then «Tu cuenta»
// (with your photo, when you have one), where signing out is. A hold on the space's tab opens the same menu (app/(app)/(tabs)/_layout.tsx).

const WIDTH = 304;
const EDGE = 12;

type Place = { top: number; right: number };

export function SpacesMenu({ open, onClose, place }: { open: boolean; onClose: () => void; place?: Place | null }) {
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { session } = useAuth();
  const { profile } = useProfile();
  const top = place?.top ?? insets.top + 64;
  return (
    <Modal visible={open} transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={themed} className="flex-1">
        <Pressable testID="spaces-menu-backdrop" accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onClose} className="absolute inset-0 bg-black/40" />
        <View
          testID="spaces-menu"
          style={{ position: 'absolute', top, right: place?.right ?? EDGE, width: WIDTH, maxWidth: '94%', maxHeight: Math.max(240, height - top - insets.bottom - 24) }}
          className="overflow-hidden rounded-3xl bg-card"
        >
          <ScrollView bounces={false}>
            <SpacesList
              flat
              onDone={onClose}
              onLeave={(path) => {
                onClose();
                router.push(path);
              }}
            />
            <ListSection flat>
              <ListRow
                testID="open-account"
                leading={
                  // Your own photo when you have one; the generic icon otherwise, rather than initials.
                  profile?.avatarPath ? (
                    <Avatar name={profile.fullName ?? ''} id={session?.user.id ?? ''} size={32} path={profile.avatarPath} />
                  ) : (
                    <RowIcon icon={User} />
                  )
                }
                title="Tu cuenta"
                subtitle={session?.user.email}
                onPress={() => {
                  onClose();
                  // Over Empresa's own page, so its header has a way back.
                  router.push('/empresa/cuenta', { withAnchor: true });
                }}
              />
            </ListSection>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** The space's logo with its arrow on its left, at the top right of a main screen: opens the menu under itself. */
export function SpaceButton() {
  const c = usePalette();
  const { active } = useActiveOrg();
  const { width } = useWindowDimensions();
  const button = useRef<ComponentRef<typeof Pressable>>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  if (!active) return null;
  return (
    <>
      <Pressable
        ref={button}
        testID="space-button"
        accessibilityRole="button"
        accessibilityLabel={`${active.name}. Cambiar de espacio y tu cuenta`}
        onPress={() => {
          button.current?.measureInWindow((x, y, w, h) => setPlace({ top: y + h + 6, right: Math.max(EDGE, width - x - w) }));
          setOpen(true);
        }}
        hitSlop={6}
        className="min-h-11 flex-row items-center active:opacity-60"
      >
        <View className="mr-1.5">
          <Icon icon={CaretDown} size={14} color={c.muted} weight="bold" />
        </View>
        <SpaceAvatar space={active} size={36} />
      </Pressable>
      <SpacesMenu open={open} onClose={() => setOpen(false)} place={place} />
    </>
  );
}
