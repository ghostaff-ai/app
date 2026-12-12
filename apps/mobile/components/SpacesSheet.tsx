import { router } from 'expo-router';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CloseButton } from '@/components/CloseButton';
import { SpacesList } from '@/components/SpacesList';
import { useColorVars } from '@/lib/theme';

// «Tus espacios» where you are (hold-space-tab.md): a hold on the space's tab opens it over the
// screen you're on, and picking a space switches to it there, without going to Empresa.

export function SpacesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View style={themed} className="flex-1 justify-end">
        <Pressable testID="spaces-sheet-backdrop" accessibilityLabel="Cerrar" onPress={onClose} className="absolute inset-0 bg-black/40" />
        <View testID="spaces-sheet" className="max-h-[80%] rounded-t-3xl bg-surface" style={{ paddingBottom: insets.bottom + 12 }}>
          <ScrollView contentContainerClassName="px-5 pt-5">
            <View className="flex-row items-center justify-between px-1">
              <Text accessibilityRole="header" className="font-display text-title2 text-ink">
                Tus espacios
              </Text>
              <CloseButton onPress={onClose} />
            </View>
            <SpacesList
              onDone={onClose}
              onLeave={(path) => {
                onClose();
                router.push(path);
              }}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
