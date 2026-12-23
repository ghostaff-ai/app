import { isPhotoType } from '@ghostaff/shared';
import * as Clipboard from 'expo-clipboard';
import { useState, useSyncExternalStore } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { UnsentNotePlayer } from '@/components/chat/UnsentNotePlayer';
import { Announced } from '@/components/ui';
import { SENDING } from '@/lib/chat';
import { tap } from '@/lib/haptics';
import { discardItem, localUriOf, type QueuedItem, queuedItems, retryItem, subscribeToQueue } from '@/lib/sendQueue';

const thingOf = (item: QueuedItem) =>
  item.kind === 'voice' ? 'la nota' : item.kind === 'words' ? 'el mensaje' : isPhotoType(item.mediaType) ? 'la foto' : 'el archivo';

/** It couldn't be written down (sendQueue.ts): the only ones a closed app or page loses. */
const VOLATILE = Platform.OS === 'web' ? 'No la cierres hasta entonces: este navegador no puede guardarlo.' : 'No cierres la app hasta entonces: no queda sitio para guardarlo.';

/** What waits to be sent as this message, once a try has failed; null while the first goes, and for any stored message. */
export function useHeldUp(messageId: string): QueuedItem | null {
  const item = () => (messageId.startsWith(SENDING) ? queuedItems().find((n) => n.id === messageId.slice(SENDING.length) && n.problem) : undefined) ?? null;
  return useSyncExternalStore(subscribeToQueue, item, item);
}

/**
 * Under a message that hasn't been stored yet (lib/sendQueue.ts), whatever it is: nothing while its first try goes, the
 * clock says it; then why it hasn't gone, and what can be done. In red only when it won't go by itself.
 */
export function OnItsWay({ messageId }: { messageId: string }) {
  const item = useHeldUp(messageId);
  const [copied, setCopied] = useState(false);
  if (!item) return null;
  const failed = item.state === 'failed';
  const recording = item.kind === 'voice' && Platform.OS !== 'web' ? localUriOf(item) : null;
  const words = item.kind === 'words' ? item.body : item.kind === 'file' ? item.caption : undefined;
  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    tap();
    setCopied(true);
  };
  return (
    <View testID="on-its-way" className="mt-1">
      <Announced className={`text-footnote ${failed ? 'text-no' : 'text-mine-muted'}`}>{item.volatile && !failed ? `${item.problem} ${VOLATILE}` : item.problem}</Announced>
      <View className="mt-1 flex-row flex-wrap items-center gap-x-4">
        <Pressable accessibilityRole="button" accessibilityLabel="Reintentar el envío" onPress={() => retryItem(item.id)} hitSlop={8} className="active:opacity-70">
          <Text className="text-footnote font-semibold text-chat-accent">Reintentar</Text>
        </Pressable>
        {recording ? <UnsentNotePlayer uri={recording} /> : null}
        {words ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Copiar el texto" onPress={() => void copy(words)} hitSlop={8} className="active:opacity-70">
            <Text className="text-footnote text-ink underline">{copied ? 'Copiado' : 'Copiar'}</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={`Descartar ${thingOf(item)}`} onPress={() => void discardItem(item.id)} hitSlop={8} className="active:opacity-70">
          <Text className="text-footnote text-mine-muted underline">Descartar</Text>
        </Pressable>
      </View>
    </View>
  );
}
