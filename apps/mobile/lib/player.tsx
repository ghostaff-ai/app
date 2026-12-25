import type { EpisodeAudio } from '@ghostaff/shared';
import { saveEpisodeProgress } from '@ghostaff/shared/services';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { clearPosition, loadPosition, savePosition } from '@/lib/audioPositions';
import { keepPlace } from '@/lib/episodePlaces';
import { voiceNoteLink } from '@/lib/hooks/useChat';
import { claimPlayback, nextAudio, releasePlayback } from '@/lib/playback';
import { supabase } from '@/lib/supabase';

// One player for the whole app (escuchar.md, decision 3): a programme's episode or
// a chat's audio plays here, so it goes on while the person moves through the app,
// with the app in the background or the phone locked, its controls on the lock
// screen. What plays shows in the bar on top of every screen (NowPlaying); a
// chat's bubble (AudioClip) is a view of it while it is the one playing.
//
// Where each was left is kept: a chat's audio on the phone (lib/audioPositions.ts),
// an episode in the database for the person (episode_progress), so the phone and
// the computer agree.

/** While it plays, a chat audio's place is kept at least this often, for an app killed in the background. */
export const KEEP_EVERY_MS = 2000;
/** An episode's place goes to the database, so less often. */
export const KEEP_EPISODE_EVERY_MS = 10_000;
/** Speeds, in order; the one chosen holds for every audio this session, as WhatsApp keeps it. */
export const SPEEDS = [1, 1.5, 2] as const;

/**
 * Listening to an audio: heard with the iPhone's ringer switched off, as an
 * audio one chose to play; it goes on with the app in the background or the
 * phone locked; and it pauses other apps' audio while it plays (the lock
 * screen's controls need that too).
 */
export const LISTENING = { playsInSilentMode: true, allowsRecording: false, shouldPlayInBackground: true, interruptionMode: 'doNotMix' } as const;

/** An episode of a programme, as the player needs it. */
export interface EpisodeTrack {
  id: string;
  programId: string;
  programName: string;
  /** The agent that publishes it: whoever sees it hears the episode and comments on it. */
  agentId: string;
  number: number;
  title: string;
  publishedOn: string;
  audios: EpisodeAudio[];
  /** The language playing. */
  lang: string;
  scriptPath: string | null;
  decisionRecordId: string | null;
  /** Where to start, in seconds: where the person left it. */
  startAt: number;
}

/** What plays: a chat's audio, or an episode. */
export interface Track {
  /** In the «voice-notes» bucket: what a bubble and its place go by. */
  path: string;
  title: string;
  /** Under the title: «La Mesa · Productor», «Ana». */
  subtitle: string;
  /** The programme's cover picture in the «documents» bucket, else none: headphones on `coverColour`. */
  coverPath?: string | null;
  coverColour: string;
  /** Who recorded it, for a person's voice note: their photo is its cover. */
  person?: { id: string; name: string };
  /** Until the audio knows its own. */
  durationMs: number | null;
  episode?: EpisodeTrack;
  /** The audio it went on from by itself, its chat's audio before it: the bar stays where that one's was. */
  after?: string;
}

export type Load = 'loading' | 'ready' | 'failed';

export interface PlayerState {
  track: Track | null;
  load: Load;
  playing: boolean;
  /** Seconds in, as shown: where it was left until the player has got there. */
  at: number;
  /** Seconds long; 0 while unknown. */
  duration: number;
  rate: number;
  /** Audios played this session: a chat bubble's dot goes. */
  played: ReadonlySet<string>;
}

let state: PlayerState = { track: null, load: 'ready', playing: false, at: 0, duration: 0, rate: 1, played: new Set() };
const listeners = new Set<() => void>();

function set(next: Partial<PlayerState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** A part of what plays: pick a value (a boolean, a number), so a bubble redraws only when it changes. */
export function usePlayer<T>(pick: (s: PlayerState) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state), () => pick(state));
}

/** What the provider does; null until it is mounted. */
interface Engine {
  play(track: Track): Promise<void>;
  cue(track: Track): void;
  pause(): void;
  seek(seconds: number): void;
  close(): void;
  setRate(rate: number): void;
}
let engine: Engine | null = null;

function need(): Engine {
  if (!engine) throw new Error('PlayerProvider is not mounted');
  return engine;
}

/** The app's player: what a bubble, the bar and the full player call. */
export const player = {
  /** Whether something plays now. */
  playing: () => state.playing,
  /** Plays `track`, from where it was left; the same track again goes on. */
  play: (track: Track) => need().play(track),
  /** Has `track` in the player without a sound, where it was left: a push about it was tapped. The one playing goes on. */
  cue: (track: Track) => need().cue(track),
  pause: () => need().pause(),
  toggle: (track?: Track) => {
    if (state.playing) need().pause();
    else if (track ?? state.track) void need().play(track ?? state.track!);
  },
  seek: (seconds: number) => need().seek(seconds),
  /** To a section's start, playing on from there. */
  jump: (seconds: number) => {
    need().seek(seconds);
    if (!state.playing && state.load === 'ready' && state.track) void need().play(state.track);
  },
  skip: (delta: number) => need().seek(state.at + delta),
  nextRate: () => need().setRate(SPEEDS[(SPEEDS.indexOf(state.rate as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] ?? 1),
  /** Stops it and takes the bar away, keeping its place. */
  close: () => need().close(),
  /** The episode in another of its languages, from the same place. */
  setLang: (lang: string) => {
    const t = state.track;
    const audio = t?.episode?.audios.find((a) => a.lang === lang);
    if (!t?.episode || !audio || audio.path === t.path) return;
    void need().play({ ...t, path: audio.path, episode: { ...t.episode, lang, startAt: state.at } });
  },
};

/** The speed as a person reads it: «1,5×». */
export const rateLabel = (rate: number) => `${String(rate).replace('.', ',')}×`;

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audio = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(audio);
  // What the player is told to pause by another audio (a voice note being recorded, an unsent one played).
  const pausable = useRef({ pause: () => audio.pause() }).current;
  const track = useRef<Track | null>(null);
  const loaded = useRef<string | null>(null);
  /** Where it is going: shown, and not kept, until the player has got there. */
  const pendingAt = useRef<number | null>(null);
  /** Where the track is and how long: the audio's own word only once it is this track's, not the one it had before. */
  const now = useRef(() => ({ time: 0, duration: 0, playing: false }));
  now.current = () => {
    const length = (track.current?.durationMs ?? 0) / 1000;
    if (loaded.current !== track.current?.path) return { time: 0, duration: length, playing: false };
    return { time: status.currentTime, duration: status.duration > 0 ? status.duration : length, playing: status.playing };
  };

  /** Keeps where `t` is: on the phone for a chat's audio, in the database for an episode. */
  const keep = useRef((_heard = false) => {});
  keep.current = (heardNow = false) => {
    const t = track.current;
    if (!t || loaded.current !== t.path || pendingAt.current !== null) return;
    const { time, duration } = now.current();
    const atEnd = heardNow || (duration > 0 && time >= duration - 0.5);
    if (t.episode) {
      const { id, lang } = t.episode;
      const place = { positionMs: atEnd ? 0 : time * 1000, heard: atEnd, lang, durationMs: status.duration > 0 ? status.duration * 1000 : null };
      keepPlace(id, place, () => saveEpisodeProgress(supabase, id, place.positionMs, place.heard, lang, place.durationMs)).catch((e: unknown) =>
        console.warn('[player] place not kept', e),
      );
      return;
    }
    void (time > 0 && !atEnd ? savePosition(t.path, time) : clearPosition(t.path));
  };

  const publish = useRef(() => {});
  publish.current = () => {
    const pending = pendingAt.current;
    const { time, duration, playing } = now.current();
    set({
      playing,
      at: pending ?? Math.min(time, duration || time),
      duration,
    });
  };

  useEffect(() => {
    // The seek to where it was left has landed (or that place isn't in this audio): its own time from now on.
    const pending = pendingAt.current;
    if (pending !== null && loaded.current === track.current?.path) {
      if (status.currentTime >= pending - 0.5 || (status.duration > 0 && pending >= status.duration)) pendingAt.current = null;
    }
    publish.current();
  }, [status.currentTime, status.duration, status.playing]);

  // Kept every few seconds while it plays, and whenever it stops short of the end.
  const lastKept = useRef(0);
  const wasPlaying = useRef(false);
  useEffect(() => {
    const every = track.current?.episode ? KEEP_EPISODE_EVERY_MS : KEEP_EVERY_MS;
    if (status.playing && Date.now() - lastKept.current >= every) {
      lastKept.current = Date.now();
      keep.current();
    }
    if (wasPlaying.current && !status.playing && !status.didJustFinish) keep.current();
    wasPlaying.current = status.playing;
  }, [status.playing, status.currentTime, status.didJustFinish]);

  // To the end: back to its start, heard; and the next audio of its chat plays, whether the chat is open or not.
  useEffect(() => {
    if (!status.didJustFinish) return;
    const t = track.current;
    audio.pause();
    void audio.seekTo(0);
    audio.setActiveForLockScreen(false);
    if (!t) return;
    keep.current(true);
    const next = t.episode ? null : nextAudio(t.path);
    if (next) void engine?.play({ ...next, after: t.path });
  }, [status.didJustFinish, audio]);

  // And when the app goes to the background, where it may be killed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') keep.current();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let speed = state.rate;
    engine = {
      async play(next) {
        claimPlayback(pausable);
        const current = track.current;
        if (current?.path !== next.path) {
          keep.current();
          audio.pause();
          track.current = next;
          loaded.current = null;
          const startAt = next.episode ? next.episode.startAt : ((await loadPosition(next.path)) ?? 0);
          if (track.current !== next) return;
          pendingAt.current = startAt > 0 ? startAt : null;
          set({ track: next, load: 'loading', playing: false, at: startAt, duration: (next.durationMs ?? 0) / 1000 });
        } else if (next !== current) {
          track.current = next;
          set({ track: next });
        }
        const t = track.current!;
        if (loaded.current !== t.path) {
          try {
            const uri = await voiceNoteLink(t.path);
            if (track.current !== t) return;
            audio.replace({ uri });
            loaded.current = t.path;
          } catch (e) {
            if (track.current === t) set({ load: 'failed' });
            console.warn('[player] not loaded', e);
            return;
          }
          set({ load: 'ready' });
          if (pendingAt.current !== null) await audio.seekTo(pendingAt.current);
        }
        await setAudioModeAsync(LISTENING).catch(() => {});
        audio.setPlaybackRate(speed);
        audio.play();
        // Android stops an audio in the background after about three minutes unless
        // it is the lock screen's; on both it puts play and pause there.
        audio.setActiveForLockScreen(true, { title: t.title, artist: t.subtitle });
        if (!state.played.has(t.path)) set({ played: new Set(state.played).add(t.path) });
      },
      cue(next) {
        const current = track.current;
        if (current && (current.path === next.path || (next.episode && current.episode?.id === next.episode.id))) return;
        keep.current();
        audio.pause();
        // Or play on the lock screen would go on with the one before.
        audio.setActiveForLockScreen(false);
        track.current = next;
        loaded.current = null;
        const startAt = next.episode?.startAt ?? 0;
        pendingAt.current = startAt > 0 ? startAt : null;
        set({ track: next, load: 'ready', playing: false, at: startAt, duration: (next.durationMs ?? 0) / 1000 });
      },
      pause: () => audio.pause(),
      seek(seconds) {
        const { duration } = now.current();
        const to = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
        if (loaded.current !== track.current?.path) {
          pendingAt.current = to;
          set({ at: to });
          return;
        }
        pendingAt.current = null;
        void audio.seekTo(to);
        set({ at: to });
      },
      close() {
        keep.current();
        audio.pause();
        audio.setActiveForLockScreen(false);
        releasePlayback(pausable);
        track.current = null;
        loaded.current = null;
        pendingAt.current = null;
        set({ track: null, playing: false, at: 0, duration: 0, load: 'ready' });
      },
      setRate(rate) {
        speed = rate;
        if (state.playing) audio.setPlaybackRate(rate);
        set({ rate });
      },
    };
    return () => {
      engine = null;
      releasePlayback(pausable);
    };
  }, [audio, pausable]);

  return children;
}
