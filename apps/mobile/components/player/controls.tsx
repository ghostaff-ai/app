import { type EpisodeSection, sectionsWithin } from '@ghostaff/shared';
import { episodeDecision, fileUrl } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { clock } from '@/components/chat/RecordingBar';
import { ArrowClockwise, ArrowCounterClockwise, Headphones, Icon, Pause, Play } from '@/components/icons';
import { useScrub } from '@/components/player/useScrub';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { DARK } from '@/lib/palette';
import { player, rateLabel, type Track, usePlayer } from '@/lib/player';
import { supabase } from '@/lib/supabase';

// The pieces both players are made of (escuchar.md, decision 3): the bar and sheet of a chat's audio
// (NowPlaying.tsx) and an episode's whole screen (EpisodePlayer.tsx). Always dark, whatever the phone says.

const P = DARK;

/** A cover's picture, from its path in the «documents» bucket; null while it loads, when it fails or there is none. */
export function useCoverUrl(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!path) return;
    let live = true;
    fileUrl(supabase, path)
      .then((u) => live && setUrl(u))
      .catch((e: unknown) => console.warn('[player] cover not read', e));
    return () => {
      live = false;
    };
  }, [path]);
  return url;
}

/**
 * A programme's cover: the picture its agent made (agent-images.md) or, while it loads, when it fails and until it
 * has one, headphones on its agent's colour. Never its name: the name is always written beside it.
 */
export function Cover({ path, colour, size }: { path?: string | null; colour: string; size: number }) {
  const url = useCoverUrl(path);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  const radius = Math.round(size * (size >= 100 ? 0.06 : 0.14));
  return (
    <View accessible={false} style={{ width: size, height: size, borderRadius: radius, backgroundColor: colour, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {url && !failed ? (
        <Image testID="cover-picture" source={{ uri: url }} onError={() => setFailed(true)} resizeMode="cover" style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
      ) : (
        <Icon icon={Headphones} size={Math.round(size * 0.45)} color="#FFFFFF" weight="fill" />
      )}
    </View>
  );
}

export function PlayPause({ size, track }: { size: number; track: Track }) {
  const playing = usePlayer((s) => s.playing);
  const load = usePlayer((s) => s.load);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Pausar' : 'Reproducir'}
      onPress={() => player.toggle(track)}
      hitSlop={Math.max(0, (44 - size) / 2)}
      className="items-center justify-center active:opacity-70"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: P.ink }}
    >
      {load === 'loading' ? (
        <ActivityIndicator color={P.surface} />
      ) : (
        <Icon icon={playing ? Pause : Play} size={Math.round(size * 0.4)} color={P.surface} weight="fill" />
      )}
    </Pressable>
  );
}

function Pill({ label, accessibilityLabel, onPress }: { label: string; accessibilityLabel: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={6}
      className="min-h-9 items-center justify-center rounded-full px-3.5 active:opacity-70"
      style={{ borderWidth: 1, borderColor: P.raised }}
    >
      <Text style={{ color: P.ink, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** Back or ahead: a round arrow with its seconds inside, as Spotify draws it. */
export function Skip({ delta, size = 56 }: { delta: number; size?: number }) {
  const glyph = Math.round(size * 0.62);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={delta < 0 ? `Atrás ${-delta} segundos` : `Adelante ${delta} segundos`}
      onPress={() => player.skip(delta)}
      className="items-center justify-center active:opacity-70"
      style={{ width: Math.max(44, size), height: Math.max(44, size) }}
    >
      <Icon icon={delta < 0 ? ArrowCounterClockwise : ArrowClockwise} size={glyph} color={P.ink} weight="regular" />
      <Text style={{ position: 'absolute', color: P.ink, fontSize: Math.max(9, Math.round(glyph * 0.3)), fontWeight: '700', marginTop: 1 }}>{Math.abs(delta)}</Text>
    </Pressable>
  );
}

/** The speed, as plain words: «1×», «1,5×», «2×». */
export function Speed() {
  const rate = usePlayer((s) => s.rate);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Velocidad ${rateLabel(rate)}, cambiar`} onPress={player.nextRate} className="min-h-11 min-w-11 items-center justify-center active:opacity-70">
      <Text style={{ color: P.ink, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{rateLabel(rate)}</Text>
    </Pressable>
  );
}

/** The episode's other language, when it comes in more than one; `plain`, as the speed's words, beside the big controls. */
export function LangPill({ track, plain = false }: { track: Track; plain?: boolean }) {
  const ep = track.episode;
  if (!ep || ep.audios.length < 2) return null;
  const langs = ep.audios.map((a) => a.lang);
  const next = langs[(langs.indexOf(ep.lang) + 1) % langs.length]!;
  const spoken = `Idioma ${ep.lang.toUpperCase()}, cambiar a ${next.toUpperCase()}`;
  if (plain) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={() => player.setLang(next)} className="min-h-11 min-w-11 items-center justify-center active:opacity-70">
        <Text style={{ color: P.ink, fontSize: 17, fontWeight: '700' }}>{ep.lang.toUpperCase()}</Text>
      </Pressable>
    );
  }
  return <Pill label={ep.lang.toUpperCase()} accessibilityLabel={spoken} onPress={() => player.setLang(next)} />;
}

const NO_SECTIONS: EpisodeSection[] = [];

/** The sections of the episode playing, in the language playing; none for a chat's audio or one published without them. */
export function useSections(): EpisodeSection[] {
  const track = usePlayer((s) => s.track);
  const duration = usePlayer((s) => s.duration);
  const all = track?.episode?.audios.find((a) => a.lang === track.episode!.lang)?.sections ?? NO_SECTIONS;
  return useMemo(() => sectionsWithin(all, duration), [all, duration]);
}

/** The scrubber's line, in one stretch per section with a gap between them, as Spotify draws an episode's chapters. */
export function SectionedLine({ sections, duration, shown }: { sections: EpisodeSection[]; duration: number; shown: number }) {
  // Until its length is known, and with no sections, one stretch.
  const starts = duration > 0 && sections.length > 1 ? sections.map((s) => s.startMs / 1000) : [0];
  return (
    <View pointerEvents="none" className="flex-row" style={{ gap: 3 }}>
      {starts.map((start, i) => {
        const length = (starts[i + 1] ?? duration) - start;
        const filled = duration > 0 && length > 0 ? Math.max(0, Math.min(1, (shown - start) / length)) : 0;
        return (
          <View key={start} testID="scrubber-stretch" style={{ flexGrow: duration > 0 ? length : 1, flexBasis: 0, height: 4, borderRadius: 2, backgroundColor: P.raised, overflow: 'hidden' }}>
            <View style={{ width: `${filled * 100}%`, height: 4, backgroundColor: P.ink }} />
          </View>
        );
      })}
    </View>
  );
}

/** Scrubbing: drag or tap along it, and the times either side; `over` is drawn on its line, `left` counts down at the right. */
export function Scrubber({ over, left = false }: { over?: ReactNode; left?: boolean }) {
  const at = usePlayer((s) => s.at);
  const duration = usePlayer((s) => s.duration);
  const sections = useSections();
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? at;
  const fraction = duration > 0 ? Math.min(1, shown / duration) : 0;
  const scrub = useScrub(
    (f) => setDragging(f * duration),
    (f) => {
      player.seek(f * duration);
      setDragging(null);
    },
    () => setDragging(null),
  );
  return (
    <View>
      <View
        {...scrub.panHandlers}
        onLayout={scrub.onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Posición"
        accessibilityValue={{ text: `${clock(Math.floor(shown))} de ${clock(Math.round(duration))}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => player.skip(e.nativeEvent.actionName === 'increment' ? 15 : -15)}
        className="justify-center"
        style={{ height: 28 }}
      >
        <SectionedLine sections={sections} duration={duration} shown={shown} />
        {over}
        <View pointerEvents="none" style={{ position: 'absolute', left: `${fraction * 100}%`, marginLeft: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: P.ink }} />
      </View>
      <View className="flex-row justify-between">
        <Text style={{ color: P.muted, fontSize: 12, fontWeight: '500', fontVariant: ['tabular-nums'] }}>{clock(Math.floor(shown))}</Text>
        <Text style={{ color: P.muted, fontSize: 12, fontWeight: '500', fontVariant: ['tabular-nums'] }}>
          {duration > 0 ? (left ? `−${clock(Math.max(0, Math.round(duration) - Math.floor(shown)))}` : clock(Math.round(duration))) : '–:––'}
        </Text>
      </View>
    </View>
  );
}

/** What the episode asks for at the end (decision 4): its question, and the way to it. */
export function EpisodeAsks({ recordId, onOpen }: { recordId: string; onOpen: () => void }) {
  const orgId = useActiveOrg().active?.id ?? null;
  const [decision, setDecision] = useState<{ id: string; question: string } | null>(null);
  useEffect(() => {
    if (!orgId) return;
    let live = true;
    episodeDecision(supabase, orgId, recordId)
      .then((d) => live && setDecision(d))
      .catch((e: unknown) => console.warn('[player] decision not read', e));
    return () => {
      live = false;
    };
  }, [orgId, recordId]);
  if (!decision) return null;
  return (
    <View className="mt-3 rounded-[20px] px-4 py-3" style={{ backgroundColor: P.card }}>
      <Text style={{ color: P.waiting, fontSize: 12, fontWeight: '700', letterSpacing: 0.3 }}>AL FINAL TE PIDE</Text>
      <Text style={{ color: P.ink, fontSize: 15, lineHeight: 20, fontWeight: '600', marginTop: 6 }}>{decision.question}</Text>
      <Pressable
        accessibilityRole="link"
        onPress={() => {
          onOpen();
          router.push(`/decision/${decision.id}`);
        }}
        className="mt-1 min-h-11 justify-center self-start active:opacity-70"
      >
        <Text style={{ color: P.ink, fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' }}>Ver la decisión</Text>
      </Pressable>
    </View>
  );
}
