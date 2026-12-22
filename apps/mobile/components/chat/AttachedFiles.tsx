import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { PhotoViewer } from '@/components/chat/PhotoViewer';
import { FileText, Icon, X } from '@/components/icons';
import { extensionOf, type ReadyFile, sizeLabel } from '@/lib/attach';
import { usePalette } from '@/lib/theme';

// What was picked, before it goes: inside the text box, above the words, so the
// box grows with it and the chat stays in sight (Álvaro, 2026-12-22; it replaces
// a preview over the whole screen). Each has its × to take it out, and a photo
// opens large on a tap. Nothing is sent until the box's «Enviar».

const isPhoto = (f: ReadyFile) => f.mediaType.startsWith('image/');

/** One photo alone shows as it is, up to this tall; several go in squares. */
const ALONE = 150;
const SQUARE = 88;

/** Something to draw a picked file from: its own address, else one made from its bytes (the web). */
function usePreviewUri(file: ReadyFile): string | null {
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    setMade(null);
    if (file.uri || !isPhoto(file) || typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(file.data);
    setMade(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return file.uri ?? made;
}

export function AttachedFiles({ files, onRemove }: { files: ReadyFile[]; onRemove: (file: ReadyFile) => void }) {
  return (
    <ScrollView
      testID="attached-files"
      horizontal
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 10, paddingTop: 10 }}
    >
      {files.map((f, i) => (
        // The same photo can be picked twice, so its name doesn't tell it apart.
        <Attached key={`${f.name}-${i}`} file={f} alone={files.length === 1} onRemove={() => onRemove(f)} />
      ))}
    </ScrollView>
  );
}

function Attached({ file, alone, onRemove }: { file: ReadyFile; alone: boolean; onRemove: () => void }) {
  const c = usePalette();
  const uri = usePreviewUri(file);
  const [full, setFull] = useState(false);
  const ratio = file.width && file.height ? file.width / file.height : 1;
  const height = alone ? ALONE : SQUARE;
  const width = alone ? Math.max(90, Math.min(220, ALONE * ratio)) : SQUARE;
  return (
    <View>
      {isPhoto(file) ? (
        <>
          <Pressable accessibilityRole="imagebutton" accessibilityLabel={`Foto ${file.name}, ver en grande`} onPress={() => setFull(true)} className="overflow-hidden rounded-2xl bg-sunk" style={{ width, height }}>
            {uri ? <Image testID="attached-photo" source={{ uri }} style={{ width, height }} resizeMode="cover" /> : <ActivityIndicator style={{ flex: 1 }} color={c.muted} />}
          </Pressable>
          <PhotoViewer uri={full ? uri : null} name={file.name} onClose={() => setFull(false)} />
        </>
      ) : (
        <View className="flex-row items-center rounded-2xl bg-sunk pl-3 pr-10" style={{ height: alone ? 60 : SQUARE, maxWidth: 260 }}>
          <Icon icon={FileText} size={28} color={c.chatAccent} weight="fill" />
          <View className="ml-2 flex-shrink">
            <Text className="text-footnote font-semibold text-ink" numberOfLines={1}>
              {file.name}
            </Text>
            <Text className="text-caption text-muted">{`${extensionOf(file.name)} · ${sizeLabel(file.data.size)}`}</Text>
          </View>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Quitar ${file.name}`}
        onPress={onRemove}
        className="absolute right-0 top-0 h-11 w-11 items-end p-1.5 active:opacity-60"
      >
        <View className="h-6 w-6 items-center justify-center rounded-full bg-black/60">
          <Icon icon={X} size={14} color="#ffffff" weight="bold" />
        </View>
      </Pressable>
    </View>
  );
}
