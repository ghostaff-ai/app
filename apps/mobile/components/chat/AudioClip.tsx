import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, type LayoutChangeEvent, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { clock } from '@/components/chat/RecordingBar';
import { Icon, Pause, Play } from '@/components/icons';
import { voiceNoteLink } from '@/lib/hooks/useChat';
import { clearPosition, loadPosition, savePosition } from '@/lib/audioPositions';
import { claimPlayback, NextAudio, registerAudio, releasePlayback, startAudio } from '@/lib/playback';
import { usePalette } from '@/lib/theme';

// An audio in the chat, whoever made it (voice.md, agent-audio.md), as in
// WhatsApp (chat-like-whatsapp.md): play, its waveform (drag along it to
// jump), the length, the speed (1×, 1.5×, 2×) once playing and, on someone
// else's you haven't played, a dot. The audio is fetched on the first play,
// through a short-lived link to the private bucket; one plays at a time
// (lib/playback.ts), and recording a voice note pauses it. A
// person's voice note wraps it with its transcript (VoiceNote), an agent's
// audio with its title (AgentAudio). It goes on playing with the app in the
// background or the phone locked, with its controls on the lock screen
// (Jaime, 2026-12-09). When it ends and the very next message is an audio too,
// that one plays (NextAudio, as WhatsApp does). Left halfway, closing the chat
// or the app, it keeps its place (lib/audioPositions.ts): opened again it shows
// where it was and goes on from there (Álvaro, 2026-12-12).

/** While it plays, its place is kept at least this often, for an app killed in the background. */
export const KEEP_EVERY_MS = 2000;

/** The speed chosen, for every audio this session, as WhatsApp keeps it. */
let speed = 1;
const SPEEDS = [1, 1.5, 2];
/** Audios played this session: their dot goes. */
const played = new Set<string>();
const BARS = 36;

/**
 * Listening to an audio: heard with the iPhone's ringer switched off, as an
 * audio one chose to play; it goes on with the app in the background or the
 * phone locked; and it pauses other apps' audio while it plays (the lock
 * screen's controls need that too).
 */
export const LISTENING = { playsInSilentMode: true, allowsRecording: false, shouldPlayInBackground: true, interruptionMode: 'doNotMix' } as const;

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
  /** What the lock screen and the notification call it while it plays. */
  title?: string;
}) {
  const c = usePalette();
  const t = TONES[tone];
  const player = useAudioPlayer(null, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [source, setSource] = useState<'none' | 'loading' | 'ready' | 'failed'>('none');
  const [rate, setRate] = useState(speed);
  const [heard, setHeard] = useState(played.has(path));
  const width = useRef(0);
  const pending = useRef(false);
  const bars = useMemo(() => barsOf(waveform, path), [waveform, path]);
  const nextAudio = useContext(NextAudio);
  // Where it was left in an earlier visit: shown, and played from, until the player has got there (or it
  // is moved by hand). Until then the player's own time (0 while it loads and seeks) is neither shown nor kept.
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const resuming = useRef<number | null>(null);
  resuming.current = resumeAt;
  const touched = useRef(false);

  useEffect(() => {
    let live = true;
    void loadPosition(path).then((at) => {
      if (live && at !== null && !touched.current) setResumeAt(at);
    });
    return () => {
      live = false;
    };
  }, [path]);

  const total = status.duration > 0 ? status.duration : (durationMs ?? 0) / 1000;
  const at = resumeAt ?? Math.min(status.currentTime, total);
  const started = status.playing || at > 0;
  const progress = total > 0 ? Math.min(1, at / total) : 0;

  // Its place, kept: once loaded, where the player is; heard to (almost) the end, forgotten.
  const ready = useRef(false);
  const now = useRef({ at: 0, total: 0 });
  now.current = { at: status.currentTime, total };
  const keep = useRef(() => {});
  keep.current = () => {
    if (!ready.current || resuming.current !== null) return;
    const { at: here, total: length } = now.current;
    void (here > 0 && (length <= 0 || here < length - 0.5) ? savePosition(path, here) : clearPosition(path));
  };

  // The seek back to where it was left has landed (or that place isn't in this audio): its own time from now on.
  useEffect(() => {
    if (resumeAt === null || source !== 'ready') return;
    if (status.currentTime >= resumeAt - 0.5 || (status.duration > 0 && resumeAt >= status.duration)) setResumeAt(null);
  }, [resumeAt, source, status.currentTime, status.duration]);

  // An audio that played to the end starts over on the next tap, and the next one in the chat plays.
  // Once per end: the chat's order changing as messages arrive must not start the next one again.
  const after = useRef({ path, nextAudio });
  after.current = { path, nextAudio };
  useEffect(() => {
    if (status.didJustFinish) {
      player.pause();
      void player.seekTo(0);
      player.setActiveForLockScreen(false);
      const { path: here, nextAudio: chain } = after.current;
      void clearPosition(here);
      const next = chain.get(here);
      if (next) startAudio(next);
    }
  }, [status.didJustFinish, player]);

  // Kept every couple of seconds while it plays, and whenever it stops short of the end (paused here,
  // by another audio, by a voice note being recorded).
  const lastKept = useRef(0);
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (status.playing && Date.now() - lastKept.current >= KEEP_EVERY_MS) {
      lastKept.current = Date.now();
      keep.current();
    }
    if (wasPlaying.current && !status.playing && !status.didJustFinish) keep.current();
    wasPlaying.current = status.playing;
  }, [status.playing, status.currentTime, status.didJustFinish]);

  // And when the chat is left or the app goes to the background, where it may be killed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') keep.current();
    });
    return () => {
      sub.remove();
      keep.current();
    };
  }, []);

  useEffect(() => () => releasePlayback(player), [player]);

  /** Loads the audio once, through a link valid for an hour. */
  const load = async (): Promise<boolean> => {
    if (source === 'ready') return true;
    if (pending.current) return false;
    pending.current = true;
    setSource('loading');
    try {
      player.replace({ uri: await voiceNoteLink(path) });
      ready.current = true;
      setSource('ready');
      return true;
    } catch {
      setSource('failed');
      return false;
    } finally {
      pending.current = false;
    }
  };

  const toggle = async () => {
    if (status.playing) {
      player.pause();
      return;
    }
    touched.current = true;
    claimPlayback(player);
    if (!(await load())) return;
    await setAudioModeAsync(LISTENING).catch(() => {});
    // Back where it was left, the first time it plays this visit.
    if (resumeAt !== null) await player.seekTo(resumeAt);
    player.setPlaybackRate(speed);
    player.play();
    // Android stops an audio in the background after about three minutes unless
    // it is the lock screen's; on both it puts play and pause there.
    player.setActiveForLockScreen(true, { title, artist: 'Ghostaff' });
    played.add(path);
    setHeard(true);
  };

  const seekTo = async (fraction: number) => {
    touched.current = true;
    if (total <= 0 || !(await load())) return;
    setResumeAt(null);
    void player.seekTo(Math.max(0, Math.min(1, fraction)) * total);
  };

  // The audio before it in the chat, when it ends, starts this one (if it isn't playing already).
  const start = useRef(() => {});
  start.current = () => {
    if (!status.playing) void toggle();
  };
  useEffect(() => registerAudio(path, () => start.current()), [path]);

  // Drag along the waveform to jump, as in WhatsApp.
  const drag = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => void seekTo(e.nativeEvent.locationX / (width.current || 1)),
        onPanResponderMove: (e) => void seekTo(e.nativeEvent.locationX / (width.current || 1)),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [total, source],
  );

  const nextSpeed = () => {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
    setRate(speed);
    if (status.playing) player.setPlaybackRate(speed);
  };

  const showDot = unplayed && !heard;

  return (
    <View className="flex-row items-center gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={status.playing ? labels.pause : labels.play}
        onPress={() => void toggle()}
        hitSlop={8}
        className="h-10 w-10 items-center justify-center rounded-full bg-chat-accent active:opacity-70"
      >
        {source === 'loading' ? <ActivityIndicator color={c.onChatAccent} /> : <Icon icon={status.playing ? Pause : Play} size={18} color={c.onChatAccent} weight="fill" />}
      </Pressable>
      <View className="flex-1">
        <View
          {...drag.panHandlers}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={labels.position}
          accessibilityValue={{ text: `${clock(Math.floor(at))} de ${clock(Math.round(total))}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => void seekTo((at + (e.nativeEvent.actionName === 'increment' ? 5 : -5)) / (total || 1))}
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
            {source === 'failed' ? 'No se puede reproducir aquí' : total > 0 ? clock(Math.round(started ? at : total)) : '–:––'}
          </Text>
          {showDot ? <View testID="voice-unplayed" className="ml-1.5 h-2 w-2 rounded-full bg-chat-accent" /> : null}
          {stamp ? <View className="ml-auto pl-2">{stamp}</View> : null}
        </View>
      </View>
      {started ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Velocidad ${rate}×, cambiar`} onPress={nextSpeed} hitSlop={8} className="min-w-9 items-center overflow-hidden rounded-full px-2 py-0.5 active:opacity-70">
          <View style={[StyleSheet.absoluteFill, { backgroundColor: c.chatAccent, opacity: 0.15 }]} />
          <Text className={`text-[12px] font-semibold text-chat-accent`}>{rate === 1.5 ? '1,5×' : `${rate}×`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
