import { useState } from 'react';
import { Linking, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { instagramHeight } from '@/lib/instagramHeight';

// An Instagram post in Instagram's own player, on the phone: it plays from Instagram, and nothing of it is kept.
// Any link in it (the profile, «Ver más en Instagram») opens outside the app. InstagramPlayer.web.tsx is its twin.

export function InstagramPlayer({ url, page }: { url: string; page: string }) {
  const [width, setWidth] = useState(0);
  return (
    <View testID="instagram" className="overflow-hidden rounded-[18px] bg-card" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: instagramHeight(width) }}>
      {width ? (
        <WebView
          source={{ uri: url }}
          accessibilityLabel="Publicación de Instagram"
          allowsInlineMediaPlayback
          allowsFullscreenVideo
          scrollEnabled={false}
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(r) => {
            // Its own frames load; the page itself never leaves the player.
            if (r.isTopFrame === false || r.url.startsWith(url) || r.url === 'about:blank') return true;
            void Linking.openURL(/^https:\/\//.test(r.url) ? r.url : page);
            return false;
          }}
        />
      ) : null}
    </View>
  );
}
