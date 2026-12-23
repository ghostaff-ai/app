import AsyncStorage from '@react-native-async-storage/async-storage';
import { describeError, type ChatMessage, type MessagePart } from '@ghostaff/shared';
import { deleteMessage, type EngineAccess, sendVoiceNote, sendVoiceNoteToThread, transcribeVoiceNote } from '@ghostaff/shared/services';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { AppState, Platform } from 'react-native';
import type { RecordedNote } from './hooks/useVoiceNote';

// What a person sent and the engine doesn't have yet, as in WhatsApp (docs/plans/ongoing/voice.md, «Sending»): a voice
// note is on its way from the moment it is let go. It stays in its chat with a clock and goes by itself, tried again
// until it arrives: after a wait that grows, when the app comes back to the front, when the browser is online again.
// Each has the id its message will have, made here, so one that arrived without the phone hearing of it isn't stored
// twice. On a phone it is a file and a record of its own, so closing the app loses nothing; on the web it lives as long
// as the page. Nothing goes while the app is closed: it goes when it is opened.

const PREFIX = 'ghostaff.sendQueue.';

/** `agent:<id>`, that agent's chat (the first note opens it), or `thread:<id>`, a chat by its id. */
export type Destination = `agent:${string}` | `thread:${string}`;

export interface QueuedNote {
  /** The id its message will have. */
  id: string;
  /** Whose it is: it only goes while they are signed in. */
  owner: string;
  dest: Destination;
  /** When it was sent, for them. */
  at: string;
  mimeType: string;
  durationMs: number;
  waveform: number[];
  /** Agent ids tagged before recording. */
  mentions: string[];
  /** The message it replies to, as it will be quoted. */
  quote: { id: string; part: MessagePart } | null;
  /** `failed`: trying again by itself won't help. The person decides. */
  state: 'waiting' | 'failed';
  /** Why it hasn't gone, once it was tried. */
  problem: string | null;
  /** Refused because the sign-in ended: it goes once they sign in again. */
  signedOut?: boolean;
}

/** Between one try and the next; the last one repeats. */
export const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

const WILL_GO = 'Aún no se ha podido enviar. Se enviará sola.';
const TOO_MANY = 'Has enviado muchas notas de voz en la última hora. Se enviará sola en un rato.';
const TOO_LONG = 'La nota es demasiado larga.';
const LOST = 'No encuentro la grabación en este dispositivo.';
const SIGNED_OUT = 'Tu sesión ha caducado. Sal y vuelve a entrar: la nota se enviará sola.';

class LostRecording extends Error {}

let items: QueuedNote[] = [];
let session: { owner: string; engine: EngineAccess } | null = null;
/** The bytes of the web's notes, which have no file. */
const audios = new Map<string, Blob>();
const listeners = new Set<() => void>();
const arrivals = new Map<string, Set<(m: ChatMessage) => void>>();
/** Destinations being emptied now: a chat's notes go one after another, in the order they were spoken. */
const busy = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const failures = new Map<string, number>();

const recordKey = (n: Pick<QueuedNote, 'owner' | 'id'>) => `${PREFIX}${n.owner}:${n.id}`;
const folder = () => new Directory(Paths.document, 'send-queue');
// Worked out each time, never kept: iOS moves the app's folder when it updates.
const fileOf = (id: string) => new File(folder(), `${id}.m4a`);

/** Where the recording is on the phone, to listen to it; null on the web. */
export const recordingOf = (id: string): string | null => (Platform.OS === 'web' ? null : fileOf(id).uri);

function set(next: QueuedNote[]): void {
  items = next;
  for (const l of listeners) l();
}

/** What waits to go, oldest first: the same array until something changes. */
export const queuedNotes = (): QueuedNote[] => items;

export function subscribeToQueue(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Told of each note stored in `dest`, before it leaves the queue. */
export function onNoteStored(dest: Destination, listener: (m: ChatMessage) => void): () => void {
  const heard = arrivals.get(dest) ?? new Set();
  heard.add(listener);
  arrivals.set(dest, heard);
  return () => {
    heard.delete(listener);
  };
}

/**
 * Puts a note on its way. Resolves once it is safe, not once it is sent: on a phone, its recording copied and written
 * down. Rejects if it can't be kept, and then it isn't in the queue: whoever recorded it still has it.
 */
export async function enqueueNote(
  owner: string,
  dest: Destination,
  note: RecordedNote,
  opts: { mentions?: string[]; quote?: QueuedNote['quote'] } = {},
): Promise<void> {
  const item: QueuedNote = {
    id: randomUUID(),
    owner,
    dest,
    at: new Date().toISOString(),
    mimeType: note.mimeType,
    durationMs: note.durationMs,
    waveform: note.waveform,
    mentions: opts.mentions ?? [],
    quote: opts.quote ?? null,
    state: 'waiting',
    problem: null,
  };
  if (Platform.OS === 'web') audios.set(item.id, note.audio);
  else {
    if (!note.file) throw new Error('a recording on a phone has a file');
    folder().create({ intermediates: true, idempotent: true });
    await new File(note.file).copy(fileOf(item.id));
    try {
      await AsyncStorage.setItem(recordKey(item), JSON.stringify(item));
    } catch (e) {
      deleteFile(item.id);
      throw e;
    }
  }
  set([...items, item]);
  void drain(dest);
}

/** Tries a note again now: «Reintentar». */
export function retryNote(id: string): void {
  const item = items.find((n) => n.id === id);
  if (!item) return;
  change(id, { state: 'waiting', problem: null, signedOut: false });
  tryNow(item.dest);
}

/** Takes a note out for good. One that arrives all the same (it was on its way) is deleted from the chat. */
export async function discardNote(id: string): Promise<void> {
  const item = items.find((n) => n.id === id);
  if (!item) return;
  set(items.filter((n) => n.id !== id));
  await forget(item);
}

/**
 * Sends what `owner` has waiting, from now until the returned function is called: what a closed app left, and what
 * they record meanwhile.
 */
export function startSendQueue(owner: string, engine: EngineAccess): () => void {
  const mine = { owner, engine };
  session = mine;
  const wake = () => {
    if (session !== mine) return;
    for (const n of items) if (n.owner === owner && n.signedOut) change(n.id, { state: 'waiting', signedOut: false });
    for (const dest of new Set(items.map((n) => n.dest))) tryNow(dest);
  };
  void load(owner)
    // Unreadable now, still on the phone: read again the next time the app starts. What is recorded meanwhile goes.
    .catch(() => {})
    .then(wake);
  const app = AppState.addEventListener('change', (s) => {
    if (s === 'active') wake();
  });
  if (Platform.OS === 'web') window.addEventListener('online', wake);
  return () => {
    app.remove();
    if (Platform.OS === 'web') window.removeEventListener('online', wake);
    if (session !== mine) return;
    session = null;
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    failures.clear();
  };
}

/** Forgets everything this person has waiting on this device: they deleted their account. */
export async function forgetQueue(owner: string): Promise<void> {
  await load(owner);
  const theirs = items.filter((n) => n.owner === owner);
  set(items.filter((n) => n.owner !== owner));
  await Promise.all(theirs.map(forget));
}

async function load(owner: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(`${PREFIX}${owner}:`));
  if (!keys.length) return;
  const kept = (await AsyncStorage.multiGet(keys)).flatMap(([, raw]) => (raw ? [JSON.parse(raw) as QueuedNote] : []));
  const fresh = kept.filter((n) => !items.some((x) => x.id === n.id));
  if (fresh.length) set([...fresh, ...items].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
}

function change(id: string, patch: Partial<QueuedNote>): void {
  const next = items.map((n) => (n.id === id ? { ...n, ...patch } : n));
  set(next);
  const item = next.find((n) => n.id === id);
  // Only how it is going: if it can't be written, the note is tried again the next time all the same.
  if (item && Platform.OS !== 'web') AsyncStorage.setItem(recordKey(item), JSON.stringify(item)).then(() => {
    // Sent or discarded while that was being written: it must not come back.
    if (!items.some((n) => n.id === id)) void AsyncStorage.removeItem(recordKey(item)).catch(() => {});
  }, () => {});
}

function deleteFile(id: string): void {
  const file = fileOf(id);
  if (file.exists) file.delete();
}

async function forget(item: QueuedNote): Promise<void> {
  audios.delete(item.id);
  if (Platform.OS === 'web') return;
  await AsyncStorage.removeItem(recordKey(item));
  deleteFile(item.id);
}

function tryNow(dest: Destination): void {
  clearTimeout(timers.get(dest));
  timers.delete(dest);
  failures.delete(dest);
  void drain(dest);
}

async function drain(dest: Destination): Promise<void> {
  const mine = session;
  // A try already waiting its turn keeps it: a new note doesn't hurry the one before.
  if (!mine || busy.has(dest) || timers.has(dest)) return;
  busy.add(dest);
  let again = false;
  try {
    while (session === mine) {
      const next = items.find((n) => n.dest === dest && n.owner === mine.owner && n.state === 'waiting');
      if (!next) break;
      if (!(await attempt(next, mine.engine))) {
        again = items.some((n) => n.id === next.id);
        if (again) break;
      }
    }
  } finally {
    busy.delete(dest);
  }
  if (session !== mine) {
    // Someone signed in while this was on its way: theirs may be waiting for it to end.
    if (session) void drain(dest);
    return;
  }
  if (!again) {
    failures.delete(dest);
    return;
  }
  const n = failures.get(dest) ?? 0;
  failures.set(dest, n + 1);
  timers.set(
    dest,
    setTimeout(() => {
      timers.delete(dest);
      void drain(dest);
    }, RETRY_MS[Math.min(n, RETRY_MS.length - 1)]),
  );
}

/** One try. False when it has to wait and be tried again; true when it is over, stored or refused for good. */
async function attempt(item: QueuedNote, engine: EngineAccess): Promise<boolean> {
  let stored: ChatMessage;
  try {
    const note = {
      id: item.id,
      audio: await audioOf(item),
      mimeType: item.mimeType,
      durationMs: item.durationMs,
      waveform: item.waveform,
      mentions: item.mentions,
      quote: item.quote?.id ?? null,
    };
    const to = item.dest.slice(item.dest.indexOf(':') + 1);
    stored = await (item.dest.startsWith('agent:') ? sendVoiceNote(engine, to, note) : sendVoiceNoteToThread(engine, to, note));
  } catch (e) {
    const refused = refusalOf(e);
    change(item.id, refused.final ? { state: 'failed', problem: refused.text, signedOut: refused.signedOut } : { problem: refused.text });
    return refused.final;
  }
  if (!items.some((n) => n.id === item.id)) {
    // Discarded while it was on its way.
    void deleteMessage(engine, stored.id).catch(() => {});
    return true;
  }
  for (const l of arrivals.get(item.dest) ?? []) l(stored);
  set(items.filter((n) => n.id !== item.id));
  // The words come after, on their own: the engine's tick asks for them if this doesn't get there (voiceNotes.ts).
  void transcribeVoiceNote(engine, stored.id).catch(() => {});
  // Left behind, it would be sent again when the app opens, and the engine would answer that it has it.
  await forget(item).catch(() => {});
  return true;
}

async function audioOf(item: QueuedNote): Promise<Blob> {
  const kept = audios.get(item.id);
  if (kept) return kept;
  if (Platform.OS === 'web' || !fileOf(item.id).exists) throw new LostRecording();
  return (await fetch(fileOf(item.id).uri)).blob();
}

/** What a failed try means: whether to stop trying, and what to tell the person. */
function refusalOf(e: unknown): { final: boolean; text: string; signedOut?: boolean } {
  if (e instanceof LostRecording) return { final: true, text: LOST };
  const { code, status } = e as { code?: unknown; status?: unknown };
  if (code === 'too_many' || status === 429) return { final: false, text: TOO_MANY };
  if (code === 'unauthorized' || status === 401) return { final: true, text: SIGNED_OUT, signedOut: true };
  if (code === 'too_large') return { final: true, text: TOO_LONG };
  if (code === 'transcription_off' || (typeof status === 'number' && status >= 400 && status < 500 && status !== 408)) return { final: true, text: describeError(e).text };
  return { final: false, text: WILL_GO };
}
