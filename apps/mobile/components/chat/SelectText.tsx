import { Modal, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ModalTouch } from '@/components/ModalTouch';
import { CloseButton } from '@/components/CloseButton';
import { useColorVars } from '@/lib/theme';

// «Seleccionar texto» in the message menu (chat-like-whatsapp.md): a bubble's text
// can't be selected in place, since holding a bubble opens its menu, so its words
// open here on a page of their own, raw, as selectable text: hold to pick any
// part of it and copy that part, as WhatsApp's «Seleccionar» does.

export function SelectText({ text, onClose }: { text: string | null; onClose: () => void }) {
  return (
    <Modal visible={text !== null} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <ModalTouch>
        {text !== null ? <Page text={text} onClose={onClose} /> : null}
      </ModalTouch>
    </Modal>
  );
}

function Page({ text, onClose }: { text: string; onClose: () => void }) {
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  const insets = useSafeAreaInsets();
  return (
    <View testID="select-text" style={[themed, { paddingTop: insets.top, paddingBottom: insets.bottom }]} className="flex-1 bg-surface">
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="font-display text-base text-ink" accessibilityRole="header">
          Seleccionar texto
        </Text>
        <CloseButton onPress={onClose} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        <Text selectable className="text-base leading-[24px] text-ink">
          {text}
        </Text>
      </ScrollView>
    </View>
  );
}
