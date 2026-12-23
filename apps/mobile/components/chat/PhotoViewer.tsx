import { Image, Modal, Pressable, View } from 'react-native';
import { ModalTouch } from '@/components/ModalTouch';
import { Icon, X } from '@/components/icons';
import { useColorVars } from '@/lib/theme';

/** A photo on the whole screen, over whatever showed it small; `uri` null keeps it closed. */
export function PhotoViewer({ uri, name, onError, onClose }: { uri: string | null; name: string; onError?: () => void; onClose: () => void }) {
  const themed = useColorVars();
  return (
    <Modal visible={uri !== null} transparent animationType="fade" onRequestClose={onClose}>
      <ModalTouch>
        <View style={themed} className="flex-1 bg-black">
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar la foto" onPress={onClose} className="absolute right-4 top-12 z-10 h-11 w-11 items-center justify-center rounded-full bg-black/60">
            <Icon icon={X} size={22} color="#ffffff" />
          </Pressable>
          {uri ? <Image source={{ uri }} onError={onError} style={{ flex: 1 }} resizeMode="contain" accessibilityLabel={name} /> : null}
        </View>
      </ModalTouch>
    </Modal>
  );
}
