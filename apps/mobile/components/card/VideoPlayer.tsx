import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Icon, Play } from '@/components/icons';

// A video on the phone: its first frame with a play button, then the phone's own controls. VideoPlayer.web.tsx
// is its twin on the web.

export function VideoPlayer({ link, height, onError }: { link: string; height: number; onError: () => void }) {
  const player = useVideoPlayer(link);
  const [started, setStarted] = useState(false);
  const [ratio, setRatio] = useState(9 / 16);
  const failed = useRef(onError);
  failed.current = onError;

  useEffect(() => {
    const status = player.addListener('statusChange', ({ status: s }) => {
      if (s === 'error') failed.current();
    });
    const track = player.addListener('videoTrackChange', ({ videoTrack }) => {
      const size = videoTrack?.size;
      if (size?.width && size.height) setRatio(size.width / size.height);
    });
    return () => {
      status.remove();
      track.remove();
    };
  }, [player]);

  return (
    <View className="overflow-hidden rounded-[18px] bg-card" style={{ aspectRatio: ratio, alignSelf: 'center', maxWidth: '100%', ...(ratio < 1 ? { height } : { width: '100%' }) }}>
      <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={started} />
      {started ? null : (
        <Pressable
          testID="video-play"
          accessibilityRole="button"
          accessibilityLabel="Ver el vídeo"
          onPress={() => {
            setStarted(true);
            player.play();
          }}
          className="absolute inset-0 items-center justify-center active:opacity-80"
        >
          <View className="h-[72px] w-[72px] items-center justify-center rounded-full" style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
            <Icon icon={Play} size={32} color="#fff" weight="fill" />
          </View>
        </Pressable>
      )}
    </View>
  );
}
