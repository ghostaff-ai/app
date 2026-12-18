import { episodeDecision } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, type LayoutChangeEvent, Modal, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { clock } from '@/components/chat/RecordingBar';
import { CaretUp, Icon, Pause, Play, X } from '@/components/icons';
import { useScrub } from '@/components/player/useScrub';
import { MONTHS_LONG } from '@/lib/format';
import { useReducedMotion } from '@/lib/motion';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { DARK, FONTS } from '@/lib/palette';
import { player, rateLabel, type Track, usePlayer } from '@/lib/player';
import { supabase } from '@/lib/supabase';

// What plays, on top (escuchar.md, decision 3; artboards «Viaja contigo», «El
// reproductor», «En el ordenador»). On a phone, a dark bar at the top of every
// screen while something plays or is paused halfway: its cover, title, pause and
// close, and a thin line of how far it is; tapped, the full player opens downward.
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

/** A programme's cover until it has a picture: its name on its colour. */
export function Cover({ name, colour, size }: { name: string; colour: string; size: number }) {
  const big = size >= 120;
  return (
    <View
      accessible={false}
      style={{ width: size, height: size, borderRadius: Math.round(size * (big ? 0.11 : 0.22)), backgroundColor: colour, justifyContent: big ? 'flex-end' : 'center', alignItems: big ? 'flex-start' : 'center', padding: big ? size * 0.085 : 2 }}
    >
      <Text
        numberOfLines={big ? 3 : 2}
        style={{ color: '#FFFFFF', fontFamily: FONTS.display, fontSize: big ? Math.round(size * 0.15) : Math.max(8, Math.round(size * 0.24)), lineHeight: big ? Math.round(size * 0.155) : undefined, textAlign: big ? 'left' : 'center' }}
      >
        {name}
      </Text>
    </View>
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

function Skip({ delta, size = 56 }: { delta: number; size?: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={delta < 0 ? `Atrás ${-delta} segundos` : `Adelante ${delta} segundos`}
      onPress={() => player.skip(delta)}
      className="items-center justify-center active:opacity-70"
      style={{ width: size, height: size }}
    >
      <Text style={{ color: P.ink, fontSize: 13, fontWeight: '700' }}>{delta < 0 ? `−${-delta}` : `+${delta}`}</Text>
    </Pressable>
  );
}

function SpeedPill() {
  const rate = usePlayer((s) => s.rate);
  return <Pill label={rateLabel(rate)} accessibilityLabel={`Velocidad ${rateLabel(rate)}, cambiar`} onPress={player.nextRate} />;
}

/** The episode's other language, when it comes in more than one. */
function LangPill({ track }: { track: Track }) {
  const ep = track.episode;
  if (!ep || ep.audios.length < 2) return null;
  const langs = ep.audios.map((a) => a.lang);
  const next = langs[(langs.indexOf(ep.lang) + 1) % langs.length]!;
  return <Pill label={ep.lang.toUpperCase()} accessibilityLabel={`Idioma ${ep.lang.toUpperCase()}, cambiar a ${next.toUpperCase()}`} onPress={() => player.setLang(next)} />;
}

/** Scrubbing: drag or tap along it, and the times either side. */
function Scrubber() {
  const at = usePlayer((s) => s.at);
  const duration = usePlayer((s) => s.duration);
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
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: P.raised }}>
          <View style={{ width: `${fraction * 100}%`, height: 4, borderRadius: 2, backgroundColor: P.ink }} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: `${fraction * 100}%`, marginLeft: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: P.ink }} />
      </View>
      <View className="flex-row justify-between">
        <Text style={{ color: P.muted, fontSize: 12, fontWeight: '500', fontVariant: ['tabular-nums'] }}>{clock(Math.floor(shown))}</Text>
        <Text style={{ color: P.muted, fontSize: 12, fontWeight: '500', fontVariant: ['tabular-nums'] }}>
          {duration > 0 ? `−${clock(Math.max(0, Math.round(duration - shown)))}` : '–:––'}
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
    <View className="mt-5 rounded-[20px] px-4 py-3.5" style={{ backgroundColor: P.card }}>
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

/** The full player, opened from the bar: it comes down from the top, and goes back up. */
export function FullPlayer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const track = usePlayer((s) => s.track);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const drop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!open) return;
    drop.setValue(still ? 1 : 0);
    if (!still) Animated.timing(drop, { toValue: 1, duration: 260, useNativeDriver: true }).start();
  }, [open, still, drop]);
  // Closed from the bar's ×, or the audio gone: the full player goes too.
  useEffect(() => {
    if (open && !track) onClose();
  }, [open, track, onClose]);
  if (!track) return null;
  const ep = track.episode;
  const leave = () => onClose();
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={leave} statusBarTranslucent>
      <Animated.View
        accessibilityViewIsModal
        style={{ flex: 1, backgroundColor: P.surface, transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-height, 0] }) }] }}
      >
        <View style={{ flex: 1, paddingTop: insets.top + 4, paddingBottom: insets.bottom + 12, paddingHorizontal: 24, width: '100%', maxWidth: 520, alignSelf: 'center' }}>
          <View className="flex-row items-center justify-between">
            <Pressable accessibilityRole="button" accessibilityLabel="Cerrar el reproductor grande" onPress={leave} className="h-11 w-11 items-center justify-center active:opacity-70">
              <Icon icon={CaretUp} size={20} color={P.ink} weight="bold" />
            </Pressable>
            <Text numberOfLines={1} style={{ flex: 1, textAlign: 'center', color: P.muted, fontSize: 13, fontWeight: '600' }}>
              {track.subtitle}
            </Text>
            <View className="w-11" />
          </View>
          <View className="mt-4 items-center">
            <Cover name={track.coverName} colour={track.coverColour} size={Math.min(260, height * 0.3)} />
          </View>
          <View className="mt-5">
            {ep ? <Text style={{ color: P.muted, fontSize: 12, fontWeight: '500' }}>{episodeDay(ep.publishedOn)}</Text> : null}
            <Text accessibilityRole="header" numberOfLines={3} style={{ color: P.ink, fontFamily: FONTS.display, fontSize: 24, lineHeight: 28, marginTop: 4 }}>
              {track.title}
            </Text>
          </View>
          <View className="mt-4">
            <Scrubber />
          </View>
          <View className="mt-2 flex-row items-center justify-between">
            <SpeedPill />
            <Skip delta={-15} />
            <PlayPause size={72} track={track} />
            <Skip delta={30} />
            {ep && ep.audios.length > 1 ? <LangPill track={track} /> : <View style={{ minWidth: 52 }} />}
          </View>
          {ep?.decisionRecordId ? <EpisodeAsks recordId={ep.decisionRecordId} onOpen={leave} /> : null}
          {ep ? (
            <View className="mt-3 flex-row gap-5">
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
        </View>
      </Animated.View>
    </Modal>
  );
}

/** The bar on a phone: cover, title, pause, close, and the line. */
function Bar({ track, onOpen }: { track: Track; onOpen: () => void }) {
  const failed = usePlayer((s) => s.load === 'failed');
  return (
    <View testID="now-playing" className="mx-2.5 mb-1 rounded-2xl pb-2.5 pl-2.5 pr-1.5 pt-1.5" style={{ backgroundColor: '#16151E' }}>
      <View className="flex-row items-center gap-1.5">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Abrir el reproductor: ${track.title}`}
          onPress={onOpen}
          className="min-h-11 flex-1 flex-row items-center gap-2.5 active:opacity-80"
        >
          <Cover name={track.coverName} colour={track.coverColour} size={36} />
          <View className="flex-1">
            <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '600' }}>
              {track.title}
            </Text>
            <Text numberOfLines={1} style={{ color: failed ? DARK.waiting : '#B9B7C8', fontSize: 12, marginTop: 1 }}>
              {failed ? 'No se ha podido cargar el audio' : track.subtitle}
            </Text>
          </View>
        </Pressable>
        <PlayPause size={34} track={track} />
        <CloseButton colour="#B9B7C8" />
      </View>
      <View className="mr-1 mt-1">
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
  const track = usePlayer((s) => s.track);
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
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
          <Bar track={track} onOpen={() => setOpen(true)} />
        </View>
      ) : null}
      <FullPlayer open={open} onClose={() => setOpen(false)} />
    </View>
  );
}

/** On a computer: a band across the top of the window with the controls in line. */
export function NowPlayingBand() {
  const track = usePlayer((s) => s.track);
  const [open, setOpen] = useState(false);
  if (!track) return null;
  return (
    <View testID="now-playing" className="min-h-16 flex-row items-center gap-4 px-5 py-1" style={{ backgroundColor: '#16151E' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Abrir el reproductor: ${track.title}`} onPress={() => setOpen(true)} className="flex-row items-center gap-3 active:opacity-80" style={{ width: 300 }}>
        <Cover name={track.coverName} colour={track.coverColour} size={40} />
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
      <SpeedPill />
      <LangPill track={track} />
      <CloseButton colour="#B9B7C8" />
      <FullPlayer open={open} onClose={() => setOpen(false)} />
    </View>
  );
}
