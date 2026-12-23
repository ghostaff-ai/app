import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'expo-router';
import { Animated, type LayoutChangeEvent, Modal, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/chat/Avatar';
import { clock } from '@/components/chat/RecordingBar';
import { Icon, X } from '@/components/icons';
import { Cover, LangPill, PlayPause, Scrubber, Skip, Speed } from '@/components/player/controls';
import { EpisodePlayer } from '@/components/player/EpisodePlayer';
import { useRise } from '@/components/player/useRise';
import { DARK } from '@/lib/palette';
import { player, type Track, usePlayer } from '@/lib/player';

// What plays, on top (escuchar.md, decision 3; artboards «Viaja contigo», «El
// reproductor», «En el ordenador»). On a phone, a dark bar at the top of every
// screen while something plays or is paused halfway, except the screen it was started on, which shows it itself
// (a chat's audio, a programme's episodes): the bar comes once you leave it (Álvaro, 2026-12-19): its cover (a voice note's, the photo
// of whoever sent it), title, how long it is, pause and close (Álvaro, 2026-12-22), and a thin line of how far it is; tapped, the full player rises from the bottom: for a chat's audio
// a sheet as tall as what it holds, dragged down by its line to close (Álvaro, 2026-12-18; no ⌄ of its own, 2026-12-19); for an
// episode the whole screen, as Spotify's (EpisodePlayer.tsx, 2026-12-23). An episode tapped on its programme's page opens it too.
// On a computer, a band across the top with the controls in line. The player is
// dark in both schemes, as a stage the page sits under.

const P = DARK;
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

function CloseButton({ colour = P.muted }: { colour?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Cerrar el reproductor" onPress={player.close} className="h-11 w-11 items-center justify-center active:opacity-70">
      <Icon icon={X} size={16} color={colour} weight="bold" />
    </Pressable>
  );
}

// Whether the full player is up: one for the app, so a programme's page can open it with the episode it starts.
let sheetOpen = false;
/** The comment the player opens at: a tapped push's. */
let atComment: string | null = null;
const sheetListeners = new Set<() => void>();
function setSheetOpen(open: boolean, comment: string | null = null) {
  if (sheetOpen === open && atComment === comment) return;
  sheetOpen = open;
  atComment = comment;
  for (const l of sheetListeners) l();
}
const subscribeSheet = (l: () => void) => {
  sheetListeners.add(l);
  return () => {
    sheetListeners.delete(l);
  };
};
/** Raises the full player from the bottom, over whatever screen is open; an episode's, at `comment` when given. */
export const openFullPlayer = (comment?: string) => setSheetOpen(true, comment ?? null);
function useSheet(): [boolean, () => void, () => void] {
  const open = useSyncExternalStore(subscribeSheet, () => sheetOpen, () => sheetOpen);
  // Nothing left to play: the sheet is down, so the next audio doesn't start with it up.
  const playing = usePlayer((s) => s.track !== null);
  useEffect(() => {
    if (!playing) setSheetOpen(false);
  }, [playing]);
  return [open, () => openFullPlayer(), () => setSheetOpen(false)];
}

/** The full player: an episode's takes the whole screen (EpisodePlayer), a chat's audio a sheet. */
export function FullPlayer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const track = usePlayer((s) => s.track);
  const comment = useSyncExternalStore(subscribeSheet, () => atComment, () => atComment);
  // Closed from the bar's ×, or the audio gone: the full player goes too.
  useEffect(() => {
    if (open && !track) onClose();
  }, [open, track, onClose]);
  if (!track) return null;
  return track.episode ? (
    <EpisodePlayer key={track.episode.id} open={open} track={track} episode={track.episode} comment={comment} onClose={onClose} />
  ) : (
    <AudioSheet open={open} track={track} onClose={onClose} />
  );
}

/**
 * A chat's audio in the full player, opened from the bar: a sheet that rises from the bottom, as tall as what it holds, and goes back
 * down when dragged, when the dim behind it is tapped or when its line is tapped (a screen reader can't drag).
 */
function AudioSheet({ open, track, onClose }: { open: boolean; track: Track; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { y, height, dismiss, drag, onHeight } = useRise(open, onClose);
  const dim = y.interpolate({ inputRange: [0, Math.max(1, height)], outputRange: [1, 0], extrapolate: 'clamp' });
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={dismiss} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.5)', opacity: dim }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar el reproductor grande" onPress={dismiss} style={{ flex: 1 }} />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          testID="full-player"
          onLayout={(e: LayoutChangeEvent) => onHeight(e.nativeEvent.layout.height)}
          {...drag}
          style={{
            width: '100%',
            maxWidth: 520,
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
                {track.subtitle}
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
            <View style={{ minWidth: 44 }} />
          </View>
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
