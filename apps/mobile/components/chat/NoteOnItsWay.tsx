import { useSyncExternalStore } from 'react';
import { Pressable, Text, View } from 'react-native';
import { UnsentNotePlayer } from '@/components/chat/UnsentNotePlayer';
import { Announced } from '@/components/ui';
import { discardNote, queuedNotes, recordingOf, retryNote, subscribeToQueue } from '@/lib/sendQueue';

/**
 * Under a voice note that hasn't been stored yet (lib/sendQueue.ts): nothing while its first try goes, the clock says
 * it; then why it hasn't gone, and what can be done. In red only when it won't go by itself.
 */
export function NoteOnItsWay({ id }: { id: string }) {
  const note = useSyncExternalStore(subscribeToQueue, queuedNotes, queuedNotes).find((n) => n.id === id);
  if (!note?.problem) return null;
  const failed = note.state === 'failed';
  const recording = recordingOf(id);
  return (
    <View className="mt-1">
      <Announced className={`text-footnote ${failed ? 'text-no' : 'text-mine-muted'}`}>{note.problem}</Announced>
      <View className="mt-1 flex-row flex-wrap items-center gap-x-4">
        <Pressable accessibilityRole="button" accessibilityLabel="Reintentar el envío" onPress={() => retryNote(id)} hitSlop={8} className="active:opacity-70">
          <Text className="text-footnote font-semibold text-chat-accent">Reintentar</Text>
        </Pressable>
        {recording ? <UnsentNotePlayer uri={recording} /> : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Descartar la nota" onPress={() => void discardNote(id)} hitSlop={8} className="active:opacity-70">
          <Text className="text-footnote text-mine-muted underline">Descartar</Text>
        </Pressable>
      </View>
    </View>
  );
}
