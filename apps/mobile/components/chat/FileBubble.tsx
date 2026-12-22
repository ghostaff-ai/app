import { type DocumentPart, isPhotoType } from '@ghostaff/shared';
import { fileUrl } from '@ghostaff/shared/services';
import { isLocalPath } from '@/lib/chat';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { PhotoViewer } from '@/components/chat/PhotoViewer';
import { extensionOf, sizeLabel } from '@/lib/attach';
import { openFile } from '@/lib/openFile';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/theme';

// A file in its bubble, as in WhatsApp (docs/plans/ongoing/chat-like-whatsapp.md,
// phase 3): a photo drawn in the bubble, full screen on a tap; any other file
// a card with its kind, name and size that opens it. Through short-lived links
// the bucket's policy only gives to people who may read the chat.

/** A link to the file, asked once per bubble. */
export function useLink(path: string, enabled: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    // Still being sent: drawn from where it is on the phone, or not yet.
    if (isLocalPath(path)) {
      setUrl(path.startsWith('sending:') ? null : path);
      return;
    }
    let alive = true;
    void fileUrl(supabase, path)
      .then((u) => alive && setUrl(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [path, enabled]);
  return url;
}

export function FileBubble({ part, mine }: { part: DocumentPart; mine: boolean }) {
  return isPhotoType(part.mediaType) ? <Photo part={part} /> : <DocumentCard part={part} mine={mine} />;
}

function Photo({ part }: { part: DocumentPart }) {
  const c = usePalette();
  const url = useLink(part.path, true);
  const [full, setFull] = useState(false);
  const ratio = part.width && part.height ? part.width / part.height : 4 / 3;
  const width = 240;
  const height = Math.max(120, Math.min(320, width / ratio));
  return (
    <>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={`Foto ${part.name}, ver en grande`} onPress={() => setFull(true)} className="mb-1 overflow-hidden rounded-xl bg-sunk" style={{ width, height }}>
        {url ? <Image testID="file-photo" source={{ uri: url }} style={{ width, height }} resizeMode="cover" /> : <ActivityIndicator style={{ flex: 1 }} color={c.muted} />}
      </Pressable>
      <PhotoViewer uri={full ? url : null} name={part.name} onClose={() => setFull(false)} />
    </>
  );
}

/** A file's kind on its colour, as its card and a quote of it show it. */
export function FileBadge({ name, small }: { name: string; small?: boolean }) {
  const ext = extensionOf(name);
  return (
    <View className={`items-center justify-center rounded-md ${small ? 'h-9 w-8' : 'h-11 w-9'}`} style={{ backgroundColor: ext === 'PDF' ? '#E24B4A' : ext.startsWith('XLS') || ext === 'CSV' ? '#1D9E75' : ext.startsWith('DOC') ? '#378ADD' : '#888780' }}>
      <Text className="text-[9px] font-bold text-white">{ext.slice(0, 4)}</Text>
    </View>
  );
}

function DocumentCard({ part, mine }: { part: DocumentPart; mine: boolean }) {
  const [busy, setBusy] = useState(false);
  const c = usePalette();
  const ext = extensionOf(part.name);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Abrir ${part.name}, ${sizeLabel(part.size)}`}
      onPress={() => {
        setBusy(true);
        void openFile(part.path, part.name).finally(() => setBusy(false));
      }}
      className="mb-1 flex-row items-center overflow-hidden rounded-xl px-2 py-2"
      style={{ alignSelf: 'stretch', minWidth: 220, backgroundColor: mine ? c.mineSunk : c.sunk }}
    >
      <FileBadge name={part.name} />
      <View className="ml-2.5 flex-1">
        <Text className={`text-[15px] text-ink`} numberOfLines={2}>
          {part.name}
        </Text>
        <Text className={`text-caption ${mine ? 'text-mine-muted' : 'text-muted opacity-80'}`}>
          {ext} · {sizeLabel(part.size)}
        </Text>
      </View>
      {busy ? <ActivityIndicator color={mine ? c.mineMuted : c.muted} /> : null}
    </Pressable>
  );
}
