import { type CardMedia, describeError, instagramPlayer } from '@ghostaff/shared';
import { cardMediaLinks, type MediaCard } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { InstagramPlayer } from '@/components/card/InstagramPlayer';
import { VideoPlayer } from '@/components/card/VideoPlayer';
import { useEngine } from '@/lib/hooks/useConnections';
import { claimTouch } from '@/lib/mediaTouch';

// The videos and pictures of a card, seen where it is answered (docs/plans/ongoing/card-media.md): one under
// another, since a sideways swipe answers the card. A video starts when it is tapped, with its sound. The links
// to the organisation's own files come from the engine and end in an hour, so «Reintentar» asks for new ones.

export function CardMediaView({ card, media, height = MEDIA_HEIGHT }: { card: MediaCard; media: CardMedia[]; height?: number }) {
  const engine = useEngine();
  const { kind, id } = card;
  const files = media.some((m) => m.kind !== 'instagram');
  const [links, setLinks] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The latest request: an answer to an earlier one, or to another card, is dropped.
  const asked = useRef(0);

  const load = useCallback(async () => {
    const n = ++asked.current;
    setLinks(null);
    setError(null);
    if (!files || !engine) return;
    try {
      const l = await cardMediaLinks(engine, { kind, id });
      if (n === asked.current) setLinks(l);
    } catch (e) {
      if (n === asked.current) setError(describeError(e).text);
    }
  }, [engine, files, kind, id]);

  useEffect(() => {
    void load();
    return () => {
      asked.current++;
    };
  }, [load]);

  return (
    <View testID="card-media" className="mt-6 gap-4" onStartShouldSetResponderCapture={claimTouch}>
      {media.map((m, i) =>
        m.kind === 'instagram' ? (
          <InstagramPlayer key={m.url} url={instagramPlayer(m.url)} page={m.url} />
        ) : error || (links && !links[m.url]) ? (
          <Failed key={m.url} text={error ?? 'No hemos podido abrirlo.'} onRetry={() => void load()} />
        ) : !links ? (
          <View key={m.url} className="h-40 items-center justify-center rounded-[18px] bg-card">
            <ActivityIndicator accessibilityLabel="Cargando" />
          </View>
        ) : m.kind === 'video' ? (
          <Video key={links[m.url]} link={links[m.url]!} height={height} onRetry={() => void load()} />
        ) : (
          <Picture key={links[m.url]} link={links[m.url]!} height={height} label={media.length > 1 ? `Imagen ${i + 1} de ${media.length}` : 'Imagen'} onRetry={() => void load()} />
        ),
      )}
    </View>
  );
}

function Video({ link, height, onRetry }: { link: string; height: number; onRetry: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Failed text="El vídeo no se puede reproducir." onRetry={onRetry} />;
  return <VideoPlayer link={link} height={height} onError={() => setFailed(true)} />;
}

function Picture({ link, height, label, onRetry }: { link: string; height: number; label: string; onRetry: () => void }) {
  const [ratio, setRatio] = useState(1);
  const [failed, setFailed] = useState(false);
  if (failed) return <Failed text="La imagen no se puede abrir." onRetry={onRetry} />;
  return (
    <Image
      source={{ uri: link }}
      accessibilityLabel={label}
      onLoad={(e) => {
        // The web's event carries the picture itself instead of its size.
        const n = e.nativeEvent as { source?: { width: number; height: number }; target?: { naturalWidth?: number; naturalHeight?: number } };
        const w = n.source?.width ?? n.target?.naturalWidth;
        const h = n.source?.height ?? n.target?.naturalHeight;
        if (w && h) setRatio(w / h);
      }}
      onError={() => setFailed(true)}
      resizeMode="contain"
      className="rounded-[18px] bg-card"
      style={{ aspectRatio: ratio, maxHeight: height, maxWidth: '100%', alignSelf: 'center', width: ratio < 1 ? height * ratio : '100%' }}
    />
  );
}

/** As tall as one gets: a reel whole, with room for the question above it and the buttons below. */
export const MEDIA_HEIGHT = 460;

function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <View className="items-center rounded-[18px] bg-card p-4">
      <Text className="text-center text-[15px] text-muted">{text}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={8} className="min-h-11 justify-center active:opacity-60">
        <Text className="text-[15px] font-semibold text-ink">Reintentar</Text>
      </Pressable>
    </View>
  );
}
