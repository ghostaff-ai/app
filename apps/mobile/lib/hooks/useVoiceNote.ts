import { AudioQuality, IOSOutputFormat, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, type RecordingOptions } from 'expo-audio';
import { holdUpdates } from '../appUpdates';
import { File } from 'expo-file-system';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { foldLevels } from '@ghostaff/shared';
import { pausePlayback } from '@/lib/playback';
import { forgetUnsentNote, keepUnsentNote, loadUnsentNote } from '@/lib/unsentNotes';

// Voice notes (voice.md), as in WhatsApp (chat-like-whatsapp.md): hold the
// mic, speak, let go; or lock it and record hands-free, with pause. The note
// goes on its way as audio (lib/sendQueue.ts), to the engine that keeps it and
// transcribes it, with how loud it was (the bubble's waveform, from the
// recorder's metering). What stays here is a note something else stopped, or
// one that couldn't be put on its way: the person decides. On a phone the
// recording stays a file until it is sent or discarded: with the chat's key
// (Composer's draftKey) it is kept where a closed app, a left chat or an ended
// sign-in don't lose it (lib/unsentNotes.ts), and comes back when the chat
// opens. The web's note is a blob in the page's memory.

/** Keeps the phone from locking itself while a note records: locking would stop it (Jaime, 2026-12-09). */
export const KEEP_AWAKE_TAG = 'voice-note';

/** A note stops by itself at 10:00 and is sent. */
export const MAX_SECONDS = 600;

/** Shorter than this, the mic was tapped by mistake: nothing is sent. */
const MIN_MILLIS = 1000;

/**
 * Speech, not music: mono, 16 kHz, 32 kbit/s, AAC in an .m4a everywhere it can
 * be, so a note recorded on a computer plays on an iPhone. The web asks the
 * browser for AAC in MP4 (Chrome, Safari) and gets its own format where it has
 * none (Firefox's WebM). Ten minutes come to about 2.4 MB, under the engine's 10 MB.
 */
export const SPEECH: RecordingOptions = {
  extension: '.m4a',
  isMeteringEnabled: true,
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/mp4;codecs=mp4a.40.2', bitsPerSecond: 32000 },
};

export type VoiceNoteState = 'idle' | 'recording' | 'paused' | 'sending';

/** Between the press and the first sound: permission, audio session, prepare. Internal; the screen sees it as idle. */
type Phase = VoiceNoteState | 'starting';

export interface RecordedNote {
  audio: Blob;
  mimeType: string;
  durationMs: number;
  /** How loud it was, folded to the bubble's bars; empty where the recorder gives no metering. */
  waveform: number[];
  /** The recording on the phone, there until whoever takes the note has it; null on the web. */
  file: string | null;
}

/** The recorder's metering (dBFS, -160 to 0) as a level from 0 to 1: speech sits between -50 and 0. */
export function levelOf(db: number | undefined): number | null {
  if (typeof db !== 'number' || !Number.isFinite(db)) return null;
  return Math.max(0, Math.min(1, (db + 50) / 50));
}

/**
 * How many of the latest levels the recording bar keeps: more than the widest
 * bar can show (a desktop browser's), since it draws only those that fit.
 */
const LIVE_LEVELS = 400;

/**
 * The microphone was refused. On a phone the composer puts «Abrir ajustes» next
 * to it (Android stops asking after the second «No permitir», iOS after the
 * first), so the way back is one tap; a browser has no settings page to open.
 */
export const DENIED =
  Platform.OS === 'web'
    ? 'Ghostaff no tiene permiso para usar el micrófono. Permítelo desde el candado de la barra de direcciones.'
    : 'Ghostaff no tiene permiso para usar el micrófono.';
const NOT_RECORDED = 'No he podido grabar. Inténtalo otra vez.';
const TOO_SHORT = 'La nota es demasiado corta.';
const NOT_SENT = 'No se ha enviado la nota.';
const TOO_MANY = 'Has enviado muchas notas de voz en la última hora. Espera un poco.';
/** Google's quota a minute, past the engine's own tries (liveFirst in transcribe.ts): the note is kept to send again. */
const BUSY = 'Hay muchas notas a la vez. La tuya sigue aquí: prueba otra vez en un minuto.';
const TOO_LONG = 'La nota es demasiado larga.';
const STOPPED = 'La nota se ha parado sin enviar.';
const WAITING = 'Tienes una nota de voz sin enviar.';
const ONE_AT_A_TIME = 'Antes, envía o descarta la nota que no se ha enviado.';
const UNREADABLE = 'No he podido abrir la nota que no se envió.';
/** The engine refused who sent it: the sign-in ended (on another device, or it ran out). */
const SIGNED_OUT =
  Platform.OS === 'web'
    ? 'Tu sesión ha caducado: vuelve a entrar.'
    : 'Tu sesión ha caducado. Sal y vuelve a entrar: la nota se queda guardada en este chat.';

/** A note that didn't go, and where its recording is on the phone (none on the web). */
interface Waiting {
  note: RecordedNote;
  file: string | null;
  /** The chat it is kept for; null when it lives only as long as the screen. */
  key: string | null;
}

/**
 * The recording's bytes and the type to send. A phone's file is always what the
 * preset writes (AAC in an .m4a, `audio/mp4`): the file read may call it
 * `audio/x-m4a`. The web hands over a typed blob URL.
 */
async function readRecording(uri: string): Promise<{ audio: Blob; mimeType: string }> {
  const audio = await (await fetch(uri)).blob();
  return { audio, mimeType: uri.startsWith('blob:') ? audio.type || 'audio/webm' : 'audio/mp4' };
}

export function useVoiceNote({ send, keepKey = null }: { send: (note: RecordedNote) => Promise<void>; keepKey?: string | null }) {
  const recorder = useAudioRecorder(SPEECH);
  const [state, setState] = useState<VoiceNoteState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** Whether a note waits to be sent again or discarded. */
  const [held, setHeld] = useState(false);
  /** Its recording on the phone, to listen to before deciding; null on the web. */
  const [heldUri, setHeldUri] = useState<string | null>(null);
  /** The latest levels, for the recording bar. */
  const [live, setLive] = useState<number[]>([]);
  /** Every level of this note, for its waveform. */
  const levels = useRef<number[]>([]);
  /** Let go before the recorder had started: drop it once it does. */
  const dropWhenStarted = useRef(false);

  // The app doesn't start again on a new version over a note being recorded or sent.
  useEffect(() => (state === 'idle' ? undefined : holdUpdates()), [state]);

  // What the callbacks below need to see now, not as of the render that made them.
  const phase = useRef<Phase>('idle');
  const clock = useRef<ReturnType<typeof setInterval> | null>(null);
  const alive = useRef(true);
  const lastMillis = useRef(0);
  /** A note that didn't go, for «Enviar». */
  const kept = useRef<Waiting | null>(null);
  const latest = useRef(send);
  latest.current = send;
  const keyNow = useRef(keepKey);
  keyNow.current = keepKey;

  const go = (next: Phase) => {
    phase.current = next;
    if (alive.current) setState(next === 'starting' ? 'idle' : next);
  };
  const hold = (waiting: Waiting | null) => {
    kept.current = waiting;
    if (!alive.current) return;
    setHeld(waiting !== null);
    setHeldUri(waiting?.file ?? null);
  };
  const stopClock = () => {
    if (clock.current) clearInterval(clock.current);
    clock.current = null;
  };
  const discardFile = (uri: string | null) => {
    if (!uri) return;
    if (uri.startsWith('blob:')) {
      URL.revokeObjectURL(uri); // the web's recording lives in memory until released
    } else {
      try {
        new File(uri).delete();
      } catch {
        // The system clears its cache on its own.
      }
    }
  };
  const release = () => setAudioModeAsync({ allowsRecording: false }).catch(() => {});

  /**
   * The recording, read, becomes a note waiting to go: kept for this chat where
   * nothing clears it. If keeping fails it stays in the cache for this screen,
   * as before there was a key.
   */
  const toWaiting = async (read: Omit<RecordedNote, 'file'>, uri: string | null): Promise<Waiting> => {
    const key = keyNow.current;
    if (!uri || !key) return { note: { ...read, file: uri }, file: uri, key: null };
    try {
      const file = await keepUnsentNote(key, uri, { durationMs: read.durationMs, waveform: read.waveform });
      return { note: { ...read, file }, file, key };
    } catch {
      return { note: { ...read, file: uri }, file: uri, key: null };
    }
  };

  /** Sent or discarded: off the phone. */
  const forget = (w: Waiting) => {
    if (w.key && w.file) void forgetUnsentNote(w.key, w.file).catch(() => discardFile(w.file));
    else discardFile(w.file);
  };

  /** Sends a note; on a failure it is kept to send again, unless it can never go. */
  const deliver = async (w: Waiting) => {
    try {
      await latest.current(w.note);
    } catch (e) {
      const { code, status } = e as { code?: string; status?: number };
      if (code === 'too_large') {
        forget(w);
        hold(null);
      } else if (!alive.current && !w.key) {
        discardFile(w.file); // the screen is gone and nothing kept it
      } else {
        hold(w);
      }
      if (alive.current) {
        setError(code === 'too_large' ? TOO_LONG : code === 'too_many' ? TOO_MANY : code === 'provider_busy' ? BUSY : code === 'unauthorized' || status === 401 ? SIGNED_OUT : NOT_SENT);
      }
      return;
    }
    forget(w);
    hold(null);
  };

  /** Stops the recorder and reads the note into memory, its file still there; null when there is nothing worth keeping. */
  const finishRecording = async (): Promise<{ note: Omit<RecordedNote, 'file'>; uri: string | null } | null> => {
    stopClock();
    // The last measure before stopping: after it the recorder reports zero.
    const durationMs = Math.max(lastMillis.current, recorder.getStatus().durationMillis || 0);
    let uri: string | null = null;
    try {
      await recorder.stop();
      uri = recorder.uri;
      void release();
      if (!uri) throw new Error('no recording');
      if (durationMs < MIN_MILLIS) {
        if (alive.current) setError(TOO_SHORT);
        discardFile(uri);
        return null;
      }
      const note = { ...(await readRecording(uri)), durationMs, waveform: foldLevels(levels.current) };
      if (uri.startsWith('blob:')) {
        discardFile(uri); // the web's blob is read into memory
        return { note, uri: null };
      }
      return { note, uri };
    } catch {
      if (alive.current) setError(NOT_RECORDED);
      discardFile(uri);
      return null;
    }
  };

  /** Letting go of the mic, «Enviar» while locked, and the 10:00 limit. */
  const finish = useCallback(async () => {
    if (phase.current === 'starting') {
      // Let go before it started: a tap, not a note.
      dropWhenStarted.current = true;
      return;
    }
    if (phase.current !== 'recording' && phase.current !== 'paused') return;
    go('sending');
    try {
      const done = await finishRecording();
      if (done) await deliver(await toWaiting(done.note, done.uri));
    } finally {
      go('idle');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder]);

  /**
   * Something else stopped the note (a call took the microphone, the app went
   * to the background): keep what there is, unsent, for the person to decide.
   */
  const interrupt = useCallback(async () => {
    if (phase.current !== 'recording' && phase.current !== 'paused') return;
    go('sending');
    try {
      const done = await finishRecording();
      if (done) {
        hold(await toWaiting(done.note, done.uri));
        if (alive.current) setError(STOPPED);
      }
    } finally {
      go('idle');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder]);

  const resend = useCallback(async () => {
    const waiting = kept.current;
    if (phase.current !== 'idle' || !waiting) return;
    setError(null);
    go('sending');
    try {
      await deliver(waiting);
    } finally {
      go('idle');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const discard = useCallback(() => {
    setError(null);
    if (kept.current) forget(kept.current);
    hold(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Clears a passing message; a note waiting to be sent keeps its line. */
  const clearError = useCallback(() => {
    if (!kept.current) setError(null);
  }, []);

  const start = useCallback(async () => {
    if (phase.current !== 'idle') return;
    // One waiting note per chat: a new one would take its place on the phone.
    if (kept.current) {
      setError(ONE_AT_A_TIME);
      return;
    }
    setError(null);
    dropWhenStarted.current = false;
    levels.current = [];
    setLive([]);
    // Claimed now so a second press can't start another, and so that the
    // background event Android's permission dialog causes finds nothing to stop.
    phase.current = 'starting';
    // An audio playing in the chat pauses at the press, keeping its place, as in WhatsApp.
    pausePlayback();
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        phase.current = 'idle';
        if (alive.current) setError(DENIED);
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      phase.current = 'idle';
      void release();
      if (alive.current) setError(NOT_RECORDED);
      return;
    }
    if (!alive.current || phase.current !== 'starting' || dropWhenStarted.current) {
      // Left the screen while asking: nothing is listening to this recording.
      phase.current = 'idle';
      recorder.stop().catch(() => {}).finally(() => discardFile(recorder.uri));
      void release();
      return;
    }
    const began = Date.now();
    lastMillis.current = 0;
    setSeconds(0);
    go('recording');
    // The recorder's own clock and state, not JS time: a call or another app
    // taking the microphone stops it, and what it has is kept unsent.
    clock.current = setInterval(() => {
      // Paused on purpose: no clock, no levels, and not an interruption.
      if (phase.current === 'paused') return;
      const status = recorder.getStatus();
      const stopped = !status.isRecording && Date.now() - began > 1000;
      if (status.durationMillis) lastMillis.current = status.durationMillis;
      const level = levelOf(status.metering);
      if (level !== null && status.isRecording) {
        levels.current.push(level);
        setLive((l) => [...l.slice(-(LIVE_LEVELS - 1)), level]);
      }
      const s = Math.min(MAX_SECONDS, Math.floor(lastMillis.current / 1000));
      setSeconds(s);
      if (s >= MAX_SECONDS) void finish();
      else if (stopped) void interrupt();
    }, 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder, finish, interrupt]);

  /** Locked and recording: stops for a moment, and goes on where it left off. */
  const pause = useCallback(() => {
    if (phase.current !== 'recording') return;
    recorder.pause();
    go('paused');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder]);

  const resume = useCallback(() => {
    if (phase.current !== 'paused') return;
    recorder.record();
    go('recording');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder]);

  const cancel = useCallback(async () => {
    if (phase.current === 'starting') {
      dropWhenStarted.current = true;
      return;
    }
    if (phase.current !== 'recording' && phase.current !== 'paused') return;
    stopClock();
    go('idle');
    setSeconds(0);
    try {
      await recorder.stop();
    } catch {
      // Nothing to keep either way.
    }
    discardFile(recorder.uri);
    void release();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder]);

  // The phone doesn't lock itself while a note records or is paused: locking
  // sends the app to the background, which stops the note (below). A failure
  // to hold the screen on (a browser without the Wake Lock API) leaves the
  // recording as it was, so it is not an error worth showing.
  const recording = state === 'recording' || state === 'paused';
  useEffect(() => {
    if (!recording) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [recording]);

  // Recording happens only while the app is open: going to the background
  // stops the note and keeps it unsent. While starting there is nothing to stop
  // yet (Android's permission dialog sends the app there).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') void interrupt();
    });
    return () => sub.remove();
  }, [interrupt]);

  // A note this chat kept from before (the app closed, the chat was left, the
  // person signed in again) waits again to be sent or discarded.
  useEffect(() => {
    if (!keepKey) return;
    let current = true;
    const usable = () => current && alive.current && !kept.current && phase.current === 'idle';
    loadUnsentNote(keepKey)
      .then(async (stored) => {
        if (!stored || !usable()) return;
        const { audio, mimeType } = await readRecording(stored.uri);
        if (!usable()) return;
        hold({ note: { audio, mimeType, durationMs: stored.durationMs, waveform: stored.waveform, file: stored.uri }, file: stored.uri, key: keepKey });
        setError(WAITING);
      })
      .catch(() => {
        if (current && alive.current) setError(UNREADABLE);
      });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keepKey]);

  // Leaving the screen mid-note stops and discards it. A note waiting to go
  // stays on the phone when the chat kept it; otherwise its file goes.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopClock();
      if (kept.current && !kept.current.key) discardFile(kept.current.file);
      kept.current = null;
      if (phase.current === 'recording' || phase.current === 'paused') {
        phase.current = 'idle';
        recorder.stop().catch(() => {}).finally(() => discardFile(recorder.uri));
        void release();
      }
    };
  }, [recorder]);

  return { state, seconds, live, error, held, heldUri, start, finish, cancel, pause, resume, resend, discard, clearError };
}
