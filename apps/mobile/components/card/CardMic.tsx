import { dictateNote } from '@ghostaff/shared/services';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { clock, LiveWave } from '@/components/chat/RecordingBar';
import { Icon, Microphone, PaperPlaneRight, Trash } from '@/components/icons';
import { tap } from '@/lib/haptics';
import { useEngine } from '@/lib/hooks/useConnections';
import { useVoiceNote } from '@/lib/hooks/useVoiceNote';
import { DARK, usePalette } from '@/lib/theme';

// A card's note, spoken (docs/plans/ongoing/card-media.md): the mic is in the card's note box, where the chat has
// its own (Jaime, 2026-12-21). A tap starts recording, and the bar that takes the box's place ends it or throws it
// away. The words come back as text into the box, where the person sees them before sending or answering. Nothing of
// the audio is kept.

/**
 * The mic for the card's note box, and the bar that shows while it records, for the screen to place where the box
 * is. `live` says the bar is recording or turning the words into text: the screen hides the box meanwhile. `onText`
 * gets what was said.
 */
export function useCardMic({
  orgId,
  onText,
  label,
}: {
  orgId: string;
  onText: (text: string) => void;
  /** Who hears it: «Hablar a Orgánico». */
  label: string;
}): { mic: ReactNode; bar: ReactNode; live: boolean } {
  const c = usePalette();
  const engine = useEngine();
  const [on, setOn] = useState(false);
  const [heard, setHeard] = useState<string | null>(null);
  const textRef = useRef(onText);
  textRef.current = onText;

  const voice = useVoiceNote({
    send: async (note) => {
      if (!engine) throw new Error('not signed in');
      const text = await dictateNote(engine, orgId, note.audio, note.mimeType);
      if (text) textRef.current(text);
      setHeard(text ? null : 'No se ha oído nada. Prueba otra vez.');
    },
  });

  const begin = () => {
    setHeard(null);
    setOn(true);
    tap();
    void voice.start();
  };

  // A note that ended by itself (the 10:00 limit, a call) or never began (no microphone) leaves the bar.
  const active = useRef(false);
  useEffect(() => {
    if (voice.state !== 'idle') active.current = true;
    else if (active.current || voice.error) {
      active.current = false;
      setOn(false);
    }
  }, [voice.state, voice.error]);

  const sending = voice.state === 'sending';
  const recording = voice.state === 'recording' || voice.state === 'paused';

  const mic = (
    <Pressable
      testID="card-mic"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Toca para hablar; lo que digas se pasa a texto"
      onPress={begin}
      hitSlop={4}
      className="ml-1 h-11 w-11 items-center justify-center rounded-full bg-chat-accent active:opacity-70"
    >
      <Icon icon={Microphone} size={22} color={c.onChatAccent} weight="fill" />
    </Pressable>
  );

  const said = voice.error ?? heard;
  const bar =
    on && (recording || voice.state === 'idle') ? (
      <View testID="card-mic-recording" className="mb-3 h-16 flex-row items-center gap-3 rounded-full bg-card px-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Borrar"
          onPress={() => {
            void voice.cancel();
            setOn(false);
          }}
          className="h-12 w-12 items-center justify-center rounded-full active:opacity-60"
        >
          <Icon icon={Trash} size={24} color={DARK.muted} />
        </Pressable>
        <View className="h-3 w-3 rounded-full bg-no" />
        <Text className="text-lg text-ink" style={{ fontVariant: ['tabular-nums'] }} accessibilityLabel={`Grabando, ${clock(voice.seconds)}`}>
          {clock(voice.seconds)}
        </Text>
        <View className="h-6 flex-1">
          <LiveWave levels={voice.live} colour={DARK.muted} />
        </View>
        <Pressable
          testID="card-mic-done"
          accessibilityRole="button"
          accessibilityLabel="Terminar y pasar a texto"
          onPress={() => {
            void voice.finish();
            setOn(false);
          }}
          className="h-12 w-12 items-center justify-center rounded-full bg-accent active:opacity-80"
        >
          <Icon icon={PaperPlaneRight} size={22} color={c.onAccent} weight="fill" />
        </Pressable>
      </View>
    ) : sending ? (
      <View testID="card-mic-sending" className="mb-3 h-16 flex-row items-center justify-center gap-2 rounded-full bg-card">
        <ActivityIndicator color={DARK.muted} />
        <Text className="text-footnote text-muted">Pasando a texto…</Text>
      </View>
    ) : voice.held ? (
      <View testID="card-mic-held" className="mb-2 flex-row items-center justify-center gap-4">
        <Text className="text-footnote text-no">{said ?? 'No se ha pasado a texto.'}</Text>
        <Pressable accessibilityRole="button" onPress={() => void voice.resend()} hitSlop={8} className="min-h-11 justify-center active:opacity-60">
          <Text className="text-footnote font-semibold text-ink">Reintentar</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={voice.discard} hitSlop={8} className="min-h-11 justify-center active:opacity-60">
          <Text className="text-footnote font-semibold text-muted">Borrar</Text>
        </Pressable>
      </View>
    ) : said ? (
      <Text className="mb-2 text-center text-footnote text-no" accessibilityLiveRegion="polite">
        {said}
      </Text>
    ) : null;

  return { mic, bar, live: on || sending };
}
