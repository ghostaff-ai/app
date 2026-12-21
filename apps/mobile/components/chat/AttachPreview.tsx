import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ModalTouch } from '@/components/ModalTouch';
import { FileText, Icon, PaperPlaneRight, X } from '@/components/icons';
import { extensionOf, type ReadyFile, sizeLabel } from '@/lib/attach';
import { useColorVars, usePalette } from '@/lib/theme';

// What was picked, before it goes, as in WhatsApp (Álvaro, 2026-12-21): the
// photo large (or the document's card), the others picked with it in a row
// below to look at, and a line to write something with it. Nothing is sent
// until «Enviar»; closing it sends nothing. The words go with the first file.

const isPhoto = (f: ReadyFile) => f.mediaType.startsWith('image/');

/** Something to draw a picked file from: its own address, else one made from its bytes (the web). */
function usePreviewUri(file: ReadyFile | undefined): string | null {
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    setMade(null);
    if (!file || file.uri || !isPhoto(file) || typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(file.data);
    setMade(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return file?.uri ?? made;
}

export function AttachPreview({ files, initialCaption = '', sending, onSend, onClose }: { files: ReadyFile[]; initialCaption?: string; sending: boolean; onSend: (caption: string) => void; onClose: () => void }) {
  const c = usePalette();
  const themed = useColorVars();
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState(0);
  const [caption, setCaption] = useState(initialCaption);
  const file = files[shown] ?? files[0];
  const uri = usePreviewUri(file);
  const many = files.length > 1;
  return (
    <Modal testID="attach-preview" visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <ModalTouch>
        <KeyboardAvoidingView style={[themed, { flex: 1, backgroundColor: '#000' }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View className="flex-row items-center px-2" style={{ paddingTop: insets.top + 4 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancelar, no enviar" onPress={onClose} className="h-11 w-11 items-center justify-center active:opacity-70">
              <Icon icon={X} size={24} color="#ffffff" />
            </Pressable>
            {many ? <Text className="ml-1 text-footnote" style={{ color: '#B9B7C8' }}>{`${shown + 1} de ${files.length}`}</Text> : null}
          </View>
          <View className="flex-1 items-center justify-center px-4">
            {!file ? null : isPhoto(file) ? (
              uri ? (
                <Image testID="attach-preview-photo" source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" accessibilityLabel={file.name} />
              ) : (
                <ActivityIndicator color="#ffffff" />
              )
            ) : (
              <View className="w-full max-w-xs items-center rounded-2xl bg-card px-5 py-8">
                <Icon icon={FileText} size={48} color={c.chatAccent} weight="fill" />
                <Text className="mt-3 text-center text-base font-semibold text-ink" numberOfLines={2}>
                  {file.name}
                </Text>
                <Text className="mt-1 text-footnote text-muted">{`${extensionOf(file.name)} · ${sizeLabel(file.data.size)}`}</Text>
              </View>
            )}
          </View>
          {many ? (
            <ScrollView horizontal contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }} showsHorizontalScrollIndicator={false}>
              {files.map((f, i) => (
                <Thumb key={`${f.name}-${i}`} file={f} index={i} selected={i === shown} onPress={() => setShown(i)} />
              ))}
            </ScrollView>
          ) : null}
          <View className="flex-row items-end gap-2 px-3 pt-2" style={{ paddingBottom: Math.max(12, insets.bottom) }}>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              placeholder="Añade un comentario…"
              placeholderTextColor="#8E8C9C"
              accessibilityLabel="Comentario"
              multiline
              className="max-h-32 min-h-[48px] flex-1 rounded-3xl px-4 py-3 text-base"
              style={{ backgroundColor: '#1F1E29', color: '#ffffff' }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Enviar"
              disabled={sending}
              onPress={() => onSend(caption.trim())}
              className="h-12 w-12 items-center justify-center rounded-full bg-chat-accent active:opacity-70"
            >
              {sending ? <ActivityIndicator color={c.onChatAccent} /> : <Icon icon={PaperPlaneRight} size={22} color={c.onChatAccent} weight="fill" />}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </ModalTouch>
    </Modal>
  );
}

function Thumb({ file, index, selected, onPress }: { file: ReadyFile; index: number; selected: boolean; onPress: () => void }) {
  const c = usePalette();
  const uri = usePreviewUri(file);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Ver ${isPhoto(file) ? 'la foto' : 'el archivo'} ${index + 1}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      className="h-14 w-14 items-center justify-center overflow-hidden rounded-lg bg-card"
      style={{ borderWidth: 2, borderColor: selected ? c.chatAccent : 'transparent' }}
    >
      {isPhoto(file) && uri ? <Image source={{ uri }} style={{ width: 56, height: 56 }} resizeMode="cover" /> : <Icon icon={FileText} size={24} color={c.muted} />}
    </Pressable>
  );
}
