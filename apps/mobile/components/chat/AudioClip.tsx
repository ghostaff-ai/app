import { type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, type LayoutChangeEvent, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { clock } from '@/components/chat/RecordingBar';
import { Icon, Pause, Play } from '@/components/icons';
import { loadPosition, savePosition } from '@/lib/audioPositions';
import { personColour } from '@/lib/chat';
import { NextAudio, registerAudio } from '@/lib/playback';
import { player, rateLabel, type Track, usePlayer } from '@/lib/player';
import { usePalette } from '@/lib/theme';

// An audio in the chat, whoever made it (voice.md, agent-audio.md), as in
// WhatsApp (chat-like-whatsapp.md): play, its waveform (drag along it to
// jump), the length, the speed (1×, 1.5×, 2×) once playing and, on someone
// else's you haven't played, a dot. The audio is fetched on the first play,
// through a short-lived link to the private bucket; one plays at a time
// (lib/playback.ts), and recording a voice note pauses it. A
// person's voice note wraps it with its transcript (VoiceNote), an agent's
// audio with its title (AgentAudio). It plays in the app's one player
// (lib/player.tsx, escuchar.md), so it goes on with the chat closed, under the
// bar on top, and with the app in the background or the phone locked, with its
// controls on the lock screen (Jaime, 2026-12-09). When it ends and the very
// next message is an audio too, that one plays (NextAudio, as WhatsApp does).
// Left halfway it keeps its place (lib/audioPositions.ts): opened again it shows
// where it was and goes on from there (Álvaro, 2026-12-12).

const BARS = 36;

/** In your own bubble, or on a card in the page's colours. Both draw in the chat's violet. */
export type AudioTone = 'mine' | 'card';

/** The length's colour; the play button, bars and speed pill are the chat accent in both. */
const TONES = {
  mine: { text: 'text-mine-muted' },
  card: { text: 'text-muted' },
} as const;

/** The bars to draw: the audio's own levels, or, without them (an agent's, an older note), a steady shape from `seed`. */
export function barsOf(waveform: number[] | undefined, seed: string): number[] {
  if (waveform?.length) {
    const out: number[] = [];
    for (let i = 0; i < BARS; i++) out.push(waveform[Math.floor((i * waveform.length) / BARS)] ?? 0);
    return out.map((l) => 0.15 + 0.85 * Math.max(0, Math.min(1, l)));
  }
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: BARS }, (_, i) => {
    h = (h * 1103515245 + 12345 + i) >>> 0;
    return 0.25 + (0.6 * ((h >>> 8) % 100)) / 100;
  });
}

export function AudioClip({
  path,
  durationMs,
  labels,
  tone = 'mine',
  waveform,
  unplayed = false,
  stamp,
  title = 'Nota de voz',
  author,
}: {
  /** In the «voice-notes» bucket; also what the steady shape and «played» go by. */
  path: string;
  /** Shown until the audio has loaded and knows its own; null when unknown. */
  durationMs: number | null;
  /** What a screen reader says: «Escuchar nota de voz», «Pausar…», «Posición en la nota». */
  labels: { play: string; pause: string; position: string };
  tone?: AudioTone;
  /** How loud it was, 0 to 1, when the recorder measured it. */
  waveform?: number[];
  /** Someone else's that arrived since the person last read the chat: a dot until played. */
  unplayed?: boolean;
  /** The bubble's time and ticks: drawn at the right end of the length's row. */
  stamp?: ReactNode;
  /** What the bar on top, the lock screen and the notification call it while it plays. */
  title?: string;
  /** Who made it: under the title in the bar, and its cover's colour. */
  author?: string;
}) {
  const c = usePalette();
  const t = TONES[tone];
  const mine = usePlayer((s) => s.track?.path === path);
  const playing = usePlayer((s) => s.track?.path === path && s.playing);
  const liveAt = usePlayer((s) => (s.track?.path === path ? s.at : 0));
  const liveTotal = usePlayer((s) => (s.track?.path === path ? s.duration : 0));
  const load = usePlayer((s) => (s.track?.path === path ? s.load : null));
  const rate = usePlayer((s) => s.rate);
  const heard = usePlayer((s) => s.played.has(path));
  const width = useRef(0);
  const bars = useMemo(() => barsOf(waveform, path), [waveform, path]);
  const next = useContext(NextAudio).get(path) ?? null;

  // Where it was left, while it isn't the one playing: read when the bubble shows, and again when it stops being it.
  const [saved, setSaved] = useState<number | null>(null);
  useEffect(() => {
    if (mine) return;
    let live = true;
    void loadPosition(path).then((at) => {
      if (live) setSaved(at);
    });
    return () => {
      live = false;
    };
  }, [path, mine]);
  // Its length, once the player has known it.
  const known = useRef(0);
  if (liveTotal > 0) known.current = liveTotal;

  const total = known.current > 0 ? known.current : (durationMs ?? 0) / 1000;
  const at = mine ? liveAt : Math.min(saved ?? 0, total || Infinity);
  const started = playing || at > 0;
  const progress = total > 0 ? Math.min(1, at / total) : 0;

  const track = (): Track => {
    const who = author ?? title;
    const subtitle = !author ? 'Ghostaff' : title === 'Nota de voz' ? `Nota de voz · ${author}` : author;
    return { path, title, subtitle, coverName: who, coverColour: personColour(who), durationMs };
  };

  const toggle = () => {
    if (playing) player.pause();
    else void player.play(track());
  };

  // Moved by hand: while it plays, the player goes there; otherwise its place is kept, for when it plays.
  const seekTo = (fraction: number) => {
    if (total <= 0) return;
    const to = Math.max(0, Math.min(1, fraction)) * total;
    if (mine) {
      player.seek(to);
      return;
    }
    setSaved(to);
    void savePosition(path, to);
  };

  // The audio before it in the chat, when it ends, starts this one (if it isn't playing already).
  const start = useRef(() => {});
  start.current = () => {
    if (!playing) void player.play(track());
  };
  useEffect(() => registerAudio(path, () => start.current(), next), [path, next]);

  // Drag along the waveform to jump, as in WhatsApp.
  const seek = useRef(seekTo);
  seek.current = seekTo;
  const drag = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => seek.current(e.nativeEvent.locationX / (width.current || 1)),
        onPanResponderMove: (e) => seek.current(e.nativeEvent.locationX / (width.current || 1)),
      }),
    [],
  );

  const showDot = unplayed && !heard;

  return (
    <View className="flex-row items-center gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? labels.pause : labels.play}
        onPress={toggle}
        hitSlop={8}
        className="h-10 w-10 items-center justify-center rounded-full bg-chat-accent active:opacity-70"
      >
        {load === 'loading' ? <ActivityIndicator color={c.onChatAccent} /> : <Icon icon={playing ? Pause : Play} size={18} color={c.onChatAccent} weight="fill" />}
      </Pressable>
      <View className="flex-1">
        <View
          {...drag.panHandlers}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={labels.position}
          accessibilityValue={{ text: `${clock(Math.floor(at))} de ${clock(Math.round(total))}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => seekTo((at + (e.nativeEvent.actionName === 'increment' ? 5 : -5)) / (total || 1))}
          onLayout={(e: LayoutChangeEvent) => {
            width.current = e.nativeEvent.layout.width;
          }}
          className="h-7 flex-row items-center justify-between"
        >
          {bars.map((h, i) => {
            const done = (i + 0.5) / bars.length <= progress;
            return (
              <View
                key={i}
                style={{ width: 2.5, height: Math.max(3, h * 26), borderRadius: 2, backgroundColor: c.chatAccent, opacity: done ? 1 : 0.35 }}
              />
            );
          })}
        </View>
        <View testID="voice-meta" className="mt-0.5 flex-row items-center">
          <Text className={`text-[11px] ${t.text}`} style={{ fontVariant: ['tabular-nums'] }}>
            {load === 'failed' ? 'No se puede reproducir aquí' : total > 0 ? clock(Math.round(started ? at : total)) : '–:––'}
          </Text>
          {showDot ? <View testID="voice-unplayed" className="ml-1.5 h-2 w-2 rounded-full bg-chat-accent" /> : null}
          {stamp ? <View className="ml-auto pl-2">{stamp}</View> : null}
        </View>
      </View>
      {started ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Velocidad ${rateLabel(rate)}, cambiar`} onPress={player.nextRate} hitSlop={8} className="min-w-9 items-center overflow-hidden rounded-full px-2 py-0.5 active:opacity-70">
          <View style={[StyleSheet.absoluteFill, { backgroundColor: c.chatAccent, opacity: 0.15 }]} />
          <Text className={`text-[12px] font-semibold text-chat-accent`}>{rateLabel(rate)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
