import { type EpisodeSection, sectionAt, sectionsWithin } from '@ghostaff/shared';
import { episodeDecision, fileUrl } from '@ghostaff/shared/services';
import { router, usePathname } from 'expo-router';
import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Animated, Image, type LayoutChangeEvent, Modal, PanResponder, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/chat/Avatar';
import { clock } from '@/components/chat/RecordingBar';
import { ArrowClockwise, ArrowCounterClockwise, Headphones, Icon, Pause, Play, X } from '@/components/icons';
import { useScrub } from '@/components/player/useScrub';
import { MONTHS_LONG } from '@/lib/format';
import { useReducedMotion } from '@/lib/motion';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { DARK } from '@/lib/palette';
import { player, rateLabel, type Track, usePlayer } from '@/lib/player';
import { supabase } from '@/lib/supabase';

// What plays, on top (escuchar.md, decision 3; artboards «Viaja contigo», «El
// reproductor», «En el ordenador»). On a phone, a dark bar at the top of every
// screen while something plays or is paused halfway, except the screen it was started on, which shows it itself
// (a chat's audio, a programme's episodes): the bar comes once you leave it (Álvaro, 2026-12-19): its cover (a voice note's, the photo
// of whoever sent it), title, how long it is, pause and close (Álvaro, 2026-12-22), and a thin line of how far it is; tapped, the full player rises from the bottom as a sheet
// as tall as what it holds, dragged down by its line to close (Álvaro, 2026-12-18, like Órdago's profile sheets;
// no ⌄ of its own, 2026-12-19); under its controls, an episode's sections, as Spotify's chapters (2026-12-22). An episode tapped on its programme's page opens the sheet too (openFullPlayer).
// On a computer, a band across the top with the controls in line. The player is
// dark in both schemes, as a stage the page sits under.

const P = DARK;
const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** «Lunes 14 de diciembre», from `2026-12-14`. */
export function episodeDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const day = new Date(y, m - 1, d);
  return `${DAYS[day.getDay()]} ${d} de ${MONTHS_LONG[m - 1]}`;
}

/** A cover's picture, from its path in the «documents» bucket; null while it loads, when it fails or there is none. */
function useCoverUrl(path: string | null | undefined): string | null {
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

/** What stands for what plays: the photo of whoever recorded a voice note, else its cover. */
function TrackCover({ track, size }: { track: Track; size: number }) {
  if (track.person) return <Avatar name={track.person.name} id={track.person.id} size={size} />;
  return <Cover path={track.coverPath} colour={track.coverColour} size={size} />;
}

/** How far it is and how long it is in all: «0:12 / 1:24». */
function Times() {
  const at = usePlayer((s) => s.at);
  const duration = usePlayer((s) => s.duration);
  const track = usePlayer((s) => s.track);
  // Until the audio has loaded, the length it was sent with.
  const total = duration > 0 ? duration : (track?.durationMs ?? 0) / 1000;
  if (total <= 0) return null;
  return (
    <Text testID="now-playing-times" style={{ color: '#B9B7C8', fontSize: 12, fontVariant: ['tabular-nums'] }}>
      {`${clock(Math.floor(at))} / ${clock(Math.round(total))}`}
    </Text>
  );
}

/** The thin line of how far it is. */
function Line({ height = 3 }: { height?: number }) {
  const at = usePlayer((s) => s.at);
  const duration = usePlayer((s) => s.duration);
  const fraction = duration > 0 ? Math.min(1, at / duration) : 0;
  return (
    <View style={{ height, borderRadius: height, backgroundColor: P.raised }}>
      <View style={{ width: `${fraction * 100}%`, height, borderRadius: height, backgroundColor: P.ink }} />
    </View>
  );
}

function PlayPause({ size, track }: { size: number; track: Track }) {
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

function CloseButton({ colour = P.muted }: { colour?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Cerrar el reproductor" onPress={player.close} className="h-11 w-11 items-center justify-center active:opacity-70">
      <Icon icon={X} size={16} color={colour} weight="bold" />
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
function Skip({ delta, size = 56 }: { delta: number; size?: number }) {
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
function Speed() {
  const rate = usePlayer((s) => s.rate);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Velocidad ${rateLabel(rate)}, cambiar`} onPress={player.nextRate} className="min-h-11 min-w-11 items-center justify-center active:opacity-70">
      <Text style={{ color: P.ink, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{rateLabel(rate)}</Text>
    </Pressable>
  );
}

/** The episode's other language, when it comes in more than one. */
function LangPill({ track }: { track: Track }) {
  const ep = track.episode;
  if (!ep || ep.audios.length < 2) return null;
  const langs = ep.audios.map((a) => a.lang);
  const next = langs[(langs.indexOf(ep.lang) + 1) % langs.length]!;
  return <Pill label={ep.lang.toUpperCase()} accessibilityLabel={`Idioma ${ep.lang.toUpperCase()}, cambiar a ${next.toUpperCase()}`} onPress={() => player.setLang(next)} />;
}

const NO_SECTIONS: EpisodeSection[] = [];

/** The sections of the episode playing, in the language playing; none for a chat's audio or one published without them. */
function useSections(): EpisodeSection[] {
  const track = usePlayer((s) => s.track);
  const duration = usePlayer((s) => s.duration);
  const all = track?.episode?.audios.find((a) => a.lang === track.episode!.lang)?.sections ?? NO_SECTIONS;
  return useMemo(() => sectionsWithin(all, duration), [all, duration]);
}

/** The scrubber's line, in one stretch per section with a gap between them, as Spotify draws an episode's chapters. */
function SectionedLine({ sections, duration, shown }: { sections: EpisodeSection[]; duration: number; shown: number }) {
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

/** The episode's sections, as Spotify's chapters: its name, what it is about, when it starts; the one playing stands out. */
function Sections() {
  const sections = useSections();
  const current = usePlayer((s) => sectionAt(sections, s.at));
  if (!sections.length) return null;
  return (
    <View testID="sections" className="mt-3">
      <Text accessibilityRole="header" style={{ color: P.ink, fontSize: 15, fontWeight: '700', marginBottom: 4 }}>
        Secciones
      </Text>
      {sections.map((s, i) => {
        const starts = clock(Math.floor(s.startMs / 1000));
        const on = i === current;
        return (
          <Pressable
            key={s.startMs}
            accessibilityRole="button"
            accessibilityLabel={`Ir a ${s.name}${s.topic ? `, ${s.topic}` : ''}, ${starts}`}
            accessibilityState={{ selected: on }}
            onPress={() => player.jump(s.startMs / 1000)}
            className="-mx-2.5 min-h-12 flex-row items-center gap-3 rounded-xl px-2.5 py-1.5 active:opacity-70"
            style={{ backgroundColor: on ? P.card : 'transparent' }}
          >
            <View className="flex-1">
              <Text numberOfLines={1} style={{ color: P.ink, fontSize: 15, fontWeight: on ? '700' : '500' }}>
                {s.name}
              </Text>
              {s.topic ? (
                <Text numberOfLines={1} style={{ color: P.muted, fontSize: 13, marginTop: 1 }}>
                  {s.topic}
                </Text>
              ) : null}
            </View>
            <Text style={{ color: on ? P.ink : P.muted, fontSize: 13, fontVariant: ['tabular-nums'] }}>{starts}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Scrubbing: drag or tap along it, and the times either side. */
function Scrubber() {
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
        <View pointerEvents="none" style={{ position: 'absolute', left: `${fraction * 100}%`, marginLeft: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: P.ink }} />
      </View>
      <View className="flex-row justify-between">
        <Text style={{ color: P.muted, fontSize: 12, fontWeight: '500', fontVariant: ['tabular-nums'] }}>{clock(Math.floor(shown))}</Text>
        <Text style={{ color: P.muted, fontSize: 12, fontWeight: '500', fontVariant: ['tabular-nums'] }}>
          {duration > 0 ? clock(Math.round(duration)) : '–:––'}
        </Text>
      </View>
    </View>
  );
}

/** What the episode asks for at the end (decision 4): its question, and the way to it. */
function EpisodeAsks({ recordId, onOpen }: { recordId: string; onOpen: () => void }) {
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

// Whether the full player is up: one for the app, so a programme's page can open it with the episode it starts.
let sheetOpen = false;
const sheetListeners = new Set<() => void>();
function setSheetOpen(open: boolean) {
  if (sheetOpen === open) return;
  sheetOpen = open;
  for (const l of sheetListeners) l();
}
const subscribeSheet = (l: () => void) => {
  sheetListeners.add(l);
  return () => {
    sheetListeners.delete(l);
  };
};
/** Raises the full player from the bottom, over whatever screen is open. */
export const openFullPlayer = () => setSheetOpen(true);
function useSheet(): [boolean, () => void, () => void] {
  const open = useSyncExternalStore(subscribeSheet, () => sheetOpen, () => sheetOpen);
  // Nothing left to play: the sheet is down, so the next audio doesn't start with it up.
  const playing = usePlayer((s) => s.track !== null);
  useEffect(() => {
    if (!playing) setSheetOpen(false);
  }, [playing]);
  return [open, openFullPlayer, () => setSheetOpen(false)];
}

/** How far a sheet is dragged down before letting go closes it, in points; or this fast, in points per millisecond. */
const CLOSE_DISTANCE = 100;
const CLOSE_VELOCITY = 0.8;

/**
 * The full player, opened from the bar: a sheet that rises from the bottom, as tall as what it holds, and goes back
 * down when dragged, when the dim behind it is tapped or when its line is tapped (a screen reader can't drag).
 */
export function FullPlayer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const track = usePlayer((s) => s.track);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const y = useRef(new Animated.Value(height)).current;
  const sheetHeight = useRef(height);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    y.setValue(still ? 0 : sheetHeight.current);
    if (!still) Animated.timing(y, { toValue: 0, duration: 260, useNativeDriver: true }).start();
  }, [open, still, y]);
  // Closed from the bar's ×, or the audio gone: the full player goes too.
  useEffect(() => {
    if (open && !track) onClose();
  }, [open, track, onClose]);
  const dismiss = useMemo(
    () => () => {
      if (still) return closeRef.current();
      Animated.timing(y, { toValue: sheetHeight.current, duration: 200, useNativeDriver: true }).start(() => closeRef.current());
    },
    [still, y],
  );
  // Under the controls the sheet scrolls when it doesn't fit; a drag that starts there is then the scroll's, not the sheet's.
  const scroll = useRef({ height: 0, content: 0, touched: false }).current;
  const drag = useMemo(
    () =>
      PanResponder.create({
        // A drag that goes down more than sideways is the sheet's; the scrubber keeps its own (it refuses to let go).
        onMoveShouldSetPanResponder: (_, g) => !(scroll.touched && scroll.content > scroll.height + 1) && g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > CLOSE_DISTANCE || g.vy > CLOSE_VELOCITY) dismiss();
          else Animated.spring(y, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => Animated.spring(y, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [y, dismiss, scroll],
  );
  if (!track) return null;
  const ep = track.episode;
  // Going somewhere else: the sheet goes at once, under the screen that opens.
  const leave = () => onClose();
  const dim = y.interpolate({ inputRange: [0, Math.max(1, sheetHeight.current)], outputRange: [1, 0], extrapolate: 'clamp' });
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={dismiss} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.5)', opacity: dim }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar el reproductor grande" onPress={dismiss} style={{ flex: 1 }} />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          testID="full-player"
          onLayout={(e: LayoutChangeEvent) => (sheetHeight.current = e.nativeEvent.layout.height)}
          {...drag.panHandlers}
          style={{
            width: '100%',
            maxWidth: 520,
            maxHeight: height - insets.top,
            alignSelf: 'center',
            backgroundColor: P.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingBottom: insets.bottom + 12,
            paddingHorizontal: 20,
            transform: [{ translateY: y }],
          }}
        >
          <Pressable testID="full-player-handle" accessibilityRole="button" accessibilityLabel="Bajar el reproductor" onPress={dismiss} className="h-7 items-center justify-center">
            <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: P.raised }} />
          </Pressable>
          <View className="flex-row items-center gap-3">
            <TrackCover track={track} size={56} />
            <View className="flex-1">
              <Text accessibilityRole="header" numberOfLines={2} style={{ color: P.ink, fontSize: 17, lineHeight: 22, fontWeight: '700' }}>
                {track.title}
              </Text>
              <Text numberOfLines={1} style={{ color: P.muted, fontSize: 13, marginTop: 2 }}>
                {ep ? `${ep.programName} · ${episodeDay(ep.publishedOn)}` : track.subtitle}
              </Text>
            </View>
          </View>
          <View className="mt-4">
            <Scrubber />
          </View>
          <View className="mt-1 flex-row items-center justify-between">
            <Speed />
            <Skip delta={-15} />
            <PlayPause size={64} track={track} />
            <Skip delta={30} />
            {ep && ep.audios.length > 1 ? <LangPill track={track} /> : <View style={{ minWidth: 44 }} />}
          </View>
          <ScrollView
            testID="full-player-scroll"
            style={{ flexGrow: 0, flexShrink: 1, marginHorizontal: -10 }}
            contentContainerStyle={{ paddingHorizontal: 10 }}
            alwaysBounceVertical={false}
            onLayout={(e: LayoutChangeEvent) => (scroll.height = e.nativeEvent.layout.height)}
            onContentSizeChange={(_, h) => (scroll.content = h)}
            onTouchStart={() => (scroll.touched = true)}
            onTouchEnd={() => (scroll.touched = false)}
            onTouchCancel={() => (scroll.touched = false)}
          >
            {ep ? <Sections /> : null}
            {ep?.decisionRecordId ? <EpisodeAsks recordId={ep.decisionRecordId} onOpen={leave} /> : null}
            {ep ? (
              <View className="mt-2 flex-row gap-5">
                {ep.scriptPath ? (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => {
                      leave();
                      router.push(`/cerebro/archivo/${ep.scriptPath}`);
                    }}
                    className="min-h-11 justify-center active:opacity-70"
                  >
                    <Text style={{ color: P.muted, fontSize: 14, fontWeight: '600' }}>Guion</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="link"
                  onPress={() => {
                    leave();
                    router.push(`/programa/${ep.programId}`);
                  }}
                  className="min-h-11 justify-center active:opacity-70"
                >
                  <Text style={{ color: P.muted, fontSize: 14, fontWeight: '600' }}>Todos los episodios</Text>
                </Pressable>
              </View>
            ) : null}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** The bar on a phone: pause first, under the thumb (Álvaro, 2026-12-18), then cover, title, close, and the line. */
function Bar({ track, onOpen }: { track: Track; onOpen: () => void }) {
  const failed = usePlayer((s) => s.load === 'failed');
  return (
    <View testID="now-playing" className="mx-2.5 mb-1 rounded-2xl pb-2.5 pl-2 pr-1.5 pt-1.5" style={{ backgroundColor: '#16151E' }}>
      <View className="flex-row items-center gap-2.5">
        <PlayPause size={34} track={track} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Abrir el reproductor: ${track.title}`}
          onPress={onOpen}
          className="min-h-11 flex-1 flex-row items-center gap-2.5 active:opacity-80"
        >
          <TrackCover track={track} size={36} />
          <View className="flex-1">
            <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '600' }}>
              {track.title}
            </Text>
            <Text numberOfLines={1} style={{ color: failed ? DARK.waiting : '#B9B7C8', fontSize: 12, marginTop: 1 }}>
              {failed ? 'No se ha podido cargar el audio' : track.subtitle}
            </Text>
          </View>
          <Times />
        </Pressable>
        <CloseButton colour="#B9B7C8" />
      </View>
      <View className="ml-1 mr-1 mt-1">
        <Line />
      </View>
    </View>
  );
}

/**
 * Every screen of a phone, with the bar above them while something plays: the bar takes the top of the screen
 * (under the clock), and the screens start below it. On an iPhone the screens are told they no longer touch the
 * clock. Android's native header always adds the clock's height itself (react-native-screens, edge to edge), so
 * there the screens keep their inset and start that much higher, under the bar, which is drawn over them.
 */
export function NowPlayingTop({ children }: { children: ReactNode }) {
  const playing = usePlayer((s) => s.track);
  const pathname = usePathname();
  // The screen each audio was started on, noted as it starts (an episode keeps its own across its languages, a
  // chat's next audio the one before it had).
  const origin = useRef<{ key: string; screen: string } | null>(null);
  const key = playing ? (playing.episode?.id ?? playing.path) : null;
  if (key !== (origin.current?.key ?? null)) {
    const goesOn = playing?.after !== undefined && playing.after === origin.current?.key;
    origin.current = key ? { key, screen: goesOn ? origin.current!.screen : pathname } : null;
  }
  const track = playing && origin.current?.screen !== pathname ? playing : null;
  const insets = useSafeAreaInsets();
  const [open, show, hide] = useSheet();
  const [barHeight, setBarHeight] = useState(0);
  const android = Platform.OS === 'android';
  // The same tree with or without the bar: the screens under it must not be drawn anew when it comes or goes.
  const below = useMemo(() => (track && !android ? { ...insets, top: 0 } : insets), [track, insets, android]);
  const offset = track ? (android ? Math.max(0, barHeight - insets.top) : barHeight) : 0;
  return (
    <View className="flex-1">
      <SafeAreaInsetsContext.Provider value={below}>
        <View className="flex-1" style={{ paddingTop: offset }}>
          {children}
        </View>
      </SafeAreaInsetsContext.Provider>
      {track ? (
        <View
          onLayout={(e: LayoutChangeEvent) => setBarHeight(e.nativeEvent.layout.height)}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 4 }}
          className="bg-surface"
        >
          <Bar track={track} onOpen={show} />
        </View>
      ) : null}
      <FullPlayer open={open} onClose={hide} />
    </View>
  );
}

/** On a computer: a band across the top of the window with the controls in line. */
export function NowPlayingBand() {
  const track = usePlayer((s) => s.track);
  const [open, show, hide] = useSheet();
  if (!track) return null;
  return (
    <View testID="now-playing" className="min-h-16 flex-row items-center gap-4 px-5 py-1" style={{ backgroundColor: '#16151E' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Abrir el reproductor: ${track.title}`} onPress={show} className="flex-row items-center gap-3 active:opacity-80" style={{ width: 300 }}>
        <TrackCover track={track} size={40} />
        <View className="flex-1">
          <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '600' }}>
            {track.title}
          </Text>
          <Text numberOfLines={1} style={{ color: '#B9B7C8', fontSize: 12, marginTop: 1 }}>
            {track.subtitle}
          </Text>
        </View>
      </Pressable>
      <Skip delta={-15} size={44} />
      <PlayPause size={40} track={track} />
      <Skip delta={30} size={44} />
      <View className="flex-1">
        <Scrubber />
      </View>
      <Speed />
      <LangPill track={track} />
      <CloseButton colour="#B9B7C8" />
      <FullPlayer open={open} onClose={hide} />
    </View>
  );
}
