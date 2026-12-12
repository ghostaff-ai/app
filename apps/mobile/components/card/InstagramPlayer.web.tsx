import { useState } from 'react';
import { View } from 'react-native';
import { instagramHeight } from '@/lib/instagramHeight';

// An Instagram post in Instagram's own player, in a frame: it plays from Instagram, and nothing of it is kept.

export function InstagramPlayer({ url }: { url: string; page: string }) {
  const [width, setWidth] = useState(0);
  return (
    <View testID="instagram" className="self-center overflow-hidden rounded-[18px] bg-card" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ width: '100%', maxWidth: 400, height: instagramHeight(width) }}>
      <iframe title="Publicación de Instagram" src={url} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" scrolling="no" style={{ border: 0, width: '100%', height: '100%' }} />
    </View>
  );
}
