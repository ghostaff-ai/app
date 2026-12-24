import { type DocumentPart, isPhotoType } from '@ghostaff/shared';
import { isLocalPath, SENDING } from '@/lib/chat';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { fileColour } from '@/components/chat/fileColours';
import { PhotoViewer } from '@/components/chat/PhotoViewer';
import { extensionOf, sizeLabel } from '@/lib/attach';
import { useSignedLink } from '@/lib/links';
import { openFile } from '@/lib/openFile';
import { usePalette } from '@/lib/theme';

// A file in its bubble, as in WhatsApp (docs/plans/ongoing/chat-like-whatsapp.md,
// phase 3): a photo drawn in the bubble, full screen on a tap; any other file
// a card with its kind, name and size that opens it. Through short-lived links
// the bucket's policy only gives to people who may read the chat.

/** What to draw a photo from: its link, or where it is on the phone while it is still being sent (null: not yet). */
export function usePhotoLink(path: string): { url: string | null; failed: () => void } {
  const local = isLocalPath(path);
  const link = useSignedLink('documents', local ? null : path);
  if (!local) return link;
  return { url: path.startsWith(SENDING) ? null : path, failed: () => {} };
}

/** `onHold`: the message's menu. The file takes the touch from its bubble, so it opens it itself. */
export function FileBubble({ part, mine, onHold }: { part: DocumentPart; mine: boolean; onHold?: () => void }) {
  return isPhotoType(part.mediaType) ? <Photo part={part} onHold={onHold} /> : <DocumentCard part={part} mine={mine} onHold={onHold} />;
}

function Photo({ part, onHold }: { part: DocumentPart; onHold?: () => void }) {
  const c = usePalette();
  const { url, failed } = usePhotoLink(part.path);
  const [full, setFull] = useState(false);
  const ratio = part.width && part.height ? part.width / part.height : 4 / 3;
  const width = 240;
  const height = Math.max(120, Math.min(320, width / ratio));
  return (
    <>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={`Foto ${part.name}, ver en grande`} onPress={() => setFull(true)} onLongPress={onHold} delayLongPress={350} className="mb-1 overflow-hidden rounded-xl bg-sunk" style={{ width, height }}>
        {url ? <Image testID="file-photo" source={{ uri: url }} onError={failed} style={{ width, height }} resizeMode="cover" /> : <ActivityIndicator style={{ flex: 1 }} color={c.muted} />}
      </Pressable>
      <PhotoViewer uri={full ? url : null} name={part.name} onError={failed} onClose={() => setFull(false)} />
    </>
  );
}

/** A file's kind on its colour, as its card and a quote of it show it. */
export function FileBadge({ name, small }: { name: string; small?: boolean }) {
  const ext = extensionOf(name);
  return (
    <View className={`items-center justify-center rounded-md ${small ? 'h-9 w-8' : 'h-11 w-9'}`} style={{ backgroundColor: fileColour(ext) }}>
      <Text
        // A picture of the kind more than text to read: its card says it again beside, in the scale's size. The badge
        // has a fixed width, four letters to fill it, so it doesn't grow with the phone's text.
        maxFontSizeMultiplier={1}
        numberOfLines={1}
        className="text-[10px] font-bold text-white"
      >
        {ext.slice(0, 4)}
      </Text>
    </View>
  );
}

function DocumentCard({ part, mine, onHold }: { part: DocumentPart; mine: boolean; onHold?: () => void }) {
  const [busy, setBusy] = useState(false);
  const c = usePalette();
  const ext = extensionOf(part.name);
  return (
    <Pressable
      // On its way, there is no link to open yet.
      disabled={isLocalPath(part.path)}
      accessibilityRole="button"
      accessibilityLabel={`Abrir ${part.name}, ${sizeLabel(part.size)}`}
      onPress={() => {
        setBusy(true);
        void openFile(part.path, part.name).finally(() => setBusy(false));
      }}
      onLongPress={onHold}
      delayLongPress={350}
      className="mb-1 flex-row items-center overflow-hidden rounded-xl px-2 py-2"
      style={{ alignSelf: 'stretch', minWidth: 220, backgroundColor: mine ? c.mineSunk : c.sunk }}
    >
      <FileBadge name={part.name} />
      <View className="ml-2.5 flex-1">
        <Text className={`text-[15px] text-ink`} numberOfLines={2}>
          {part.name}
        </Text>
        <Text className={`text-caption ${mine ? 'text-mine-muted' : 'text-muted'}`}>
          {ext} · {sizeLabel(part.size)}
        </Text>
      </View>
      {busy ? <ActivityIndicator color={mine ? c.mineMuted : c.muted} /> : null}
    </Pressable>
  );
}
