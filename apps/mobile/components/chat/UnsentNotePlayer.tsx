import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect } from 'react';
import { Pressable, Text } from 'react-native';
import { LISTENING } from '@/components/chat/AudioClip';
import { claimPlayback, releasePlayback } from '@/lib/playback';

/** «Escuchar» next to a voice note that didn't go: its recording on the phone, before sending or discarding it. */
export function UnsentNotePlayer({ uri }: { uri: string }) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    if (status.didJustFinish) {
      player.pause();
      void player.seekTo(0);
    }
  }, [status.didJustFinish, player]);
  useEffect(() => () => releasePlayback(player), [player]);

  const toggle = async () => {
    if (status.playing) {
      player.pause();
      return;
    }
    claimPlayback(player);
    await setAudioModeAsync(LISTENING).catch(() => {});
    player.play();
  };

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={status.playing ? 'Pausar la nota' : 'Escuchar la nota'} onPress={() => void toggle()} hitSlop={8} className="active:opacity-70">
      <Text className="text-footnote text-ink underline">{status.playing ? 'Pausar' : 'Escuchar'}</Text>
    </Pressable>
  );
}
