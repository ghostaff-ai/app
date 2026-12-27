import AsyncStorage from '@react-native-async-storage/async-storage';
import { describeError, isPhotoType, withoutAppPasswords, withTimeout, type ChatMessage, type MessagePart } from '@ghostaff/shared';
import { askAgent, deleteMessage, type EngineAccess, sendFileToAgent, sendFileToThread, sendVoiceNote, sendVoiceNoteToThread, sendWords, transcribeVoiceNote } from '@ghostaff/shared/services';
import { randomUUID } from 'expo-crypto';
import { AppState, Platform } from 'react-native';
import type { ReadyFile } from './attach';
import { connection } from './connection';
import type { RecordedNote } from './hooks/useVoiceNote';
import { type Bytes, deviceFiles } from './deviceFiles';
import { REPLY_FAILED, replyFailed } from './replyFailures';
import { supabase } from './supabase';

// What a person sent and Ghostaff doesn't have yet, as in WhatsApp (docs/plans/ideas/feels-instant.md): words, photos,
// files and voice notes are in their chat from the moment they are sent. Each stays there with a clock and goes by
// itself, tried again until it arrives: after a wait that grows, when the app comes back to the front, when the service
// answers again (connection.ts) or the browser is online again. A chat's go one after another, in the order they were sent, whatever their kind.
//
// Each has the id its message will have, made here, and the database and the engine keep one message per id: one that
// arrived without the phone hearing of it isn't stored twice. Each is a record of its own on the device, its bytes
// beside it (deviceFiles.ts), so closing the app or the page loses nothing; where it can't be written down, the chat says
// so. Nothing goes while the app is closed: it goes when it is opened.

const { dropBytes, keepBytes, localUri, openBytes, readBytes } = deviceFiles({ folder: 'send-queue', database: 'ghostaff.sendQueue' });

const PREFIX = 'ghostaff.sendQueue.';
/** Chats whose agent still has to be asked to answer what was stored there. */
const OWED = 'ghostaff.sendQueueReply.';

/** `agent:<id>`, that agent's chat (the first message opens it), or `thread:<id>`, a chat by its id. */
export type Destination = `agent:${string}` | `thread:${string}`;

interface Queued {
  /** The id its message will have. */
  id: string;
  /** Whose it is: it only goes while they are signed in. */
  owner: string;
  dest: Destination;
  /** When it was sent, for them. No two are the same: it is their order too. */
  at: string;
  /** The message it replies to, as it will be quoted. */
  quote: { id: string; part: MessagePart } | null;
  /** `failed`: trying again by itself won't help. The person decides. */
  state: 'waiting' | 'failed';
  /** Why it hasn't gone, once it was tried. */
  problem: string | null;
  /** Sent together (several photos, or words too long to go with them): the agent answers them once. */
  batch?: string;
  /** It could not be written down: closing the app or the page loses it. */
  volatile?: boolean;
}

export interface QueuedNote extends Queued {
  kind: 'voice';
  mimeType: string;
  durationMs: number;
  waveform: number[];
  /** Agent ids tagged before recording. */
  mentions: string[];
}

/** The card some words are about, quoted above them. */
export type About = { decisionId: string; question: string } | { proposal: string } | { actionId: string };

export interface QueuedWords extends Queued {
  kind: 'words';
  body: string;
  about?: About;
}

export interface QueuedFile extends Queued {
  kind: 'file';
  mediaType: string;
  name: string;
  size: number;
  width?: number;
  height?: number;
  caption?: string;
}

export type QueuedItem = QueuedNote | QueuedWords | QueuedFile;

/** Between one try and the next; the last one repeats. */
export const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];
/** Words that got no answer by then are tried again: supabase-js waits for ever. */
const WORDS_TIMEOUT_MS = 30_000;
/** What a caption may take in its header, encoded; longer words go as a message of their own, before the files. */
const MAX_CAPTION = 6_000;

class LostBytes extends Error {}

let items: QueuedItem[] = [];
interface Session {
  owner: string;
  engine: EngineAccess;
}
let session: Session | null = null;
const listeners = new Set<() => void>();
const arrivals = new Map<Destination, Set<(m: ChatMessage) => void>>();
/** Being written down now: each goes once it is safe. */
const saves = new Map<string, Promise<void>>();
/** Destinations being emptied now. */
const busy = new Set<Destination>();
const timers = new Map<Destination, ReturnType<typeof setTimeout>>();
const failures = new Map<Destination, number>();
/** Agents' chats known by their id too: both are one queue. */
const agentOf = new Map<string, string>();
/** Replies being asked for now, by their record's key. */
const asking = new Set<string>();

const recordKey = (n: Pick<Queued, 'owner' | 'id'>) => `${PREFIX}${n.owner}:${n.id}`;
const owedKey = (owner: string, threadId: string) => `${OWED}${owner}:${threadId}`;

/** The name its bytes are kept under; null for words. A file keeps its extension, which is how a phone knows how to open it. */
function bytesName(item: QueuedItem): string | null {
  if (item.kind === 'voice') return `${item.id}.m4a`;
  if (item.kind === 'file') return `${item.id}${/\.[a-z0-9]{1,8}$/i.exec(item.name)?.[0].toLowerCase() ?? ''}`;
  return null;
}

/** Where its photo, file or recording is on this device, to draw or open it; null when there is none. */
export function localUriOf(item: QueuedItem): string | null {
  const name = bytesName(item);
  return name ? localUri(name) : null;
}

function set(next: QueuedItem[]): void {
  items = next;
  for (const l of listeners) l();
}

/** What waits to go, oldest first: the same array until something changes. */
export const queuedItems = (): QueuedItem[] => items;

export function subscribeToQueue(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Told of each message stored in `dest`, before it leaves the queue. */
export function onStored(dest: Destination, listener: (m: ChatMessage) => void): () => void {
  const heard = arrivals.get(dest) ?? new Set();
  heard.add(listener);
  arrivals.set(dest, heard);
  return () => {
    heard.delete(listener);
  };
}

/** Says which agent's chat a chat is, so what is sent to it by its id (a card's words) waits in line with the rest. */
export function knowAgentChat(threadId: string, agentId: string): void {
  agentOf.set(threadId, agentId);
}

const laneOf = (dest: Destination): Destination => {
  const agent = dest.startsWith('thread:') ? agentOf.get(dest.slice('thread:'.length)) : undefined;
  return agent ? `agent:${agent}` : dest;
};

let last = 0;
function start(owner: string, dest: Destination, quote: Queued['quote'] = null) {
  // After every other, though the phone's clock may have gone back or two are sent in the same instant.
  last = Math.max(Date.now(), last + 1, ...items.map((n) => Date.parse(n.at) + 1));
  return { id: randomUUID(), owner, dest: laneOf(dest), at: new Date(last).toISOString(), quote, state: 'waiting' as const, problem: null };
}

const noPasswords = (text: string) => {
  // The composer takes them out and offers the safe field; whatever else writes here must not leave one on the device.
  if (withoutAppPasswords(text).found.length) throw new Error('Eso parece una contraseña: no la he enviado.');
};

/**
 * Puts words on their way. They are in the chat when this returns; the promise resolves once they are written down.
 * Throws, and sends nothing, if there is an app password among them.
 */
export function enqueueWords(owner: string, dest: Destination, body: string, opts: { quote?: Queued['quote']; about?: About } = {}): Promise<void> {
  noPasswords(body);
  return put([[{ ...start(owner, dest, opts.quote), kind: 'words', body, ...(opts.about ? { about: opts.about } : {}) }]]);
}

/** Puts photos or files on their way, together: the words and the quote go with the first. As `enqueueWords` in the rest. */
export function enqueueFiles(owner: string, dest: Destination, files: ReadyFile[], opts: { caption?: string; quote?: Queued['quote'] } = {}): Promise<void> {
  const caption = opts.caption?.trim() ?? '';
  noPasswords(caption);
  const apart = encodeURIComponent(caption).length > MAX_CAPTION;
  const batch = files.length > 1 || apart ? { batch: randomUUID() } : {};
  let quote = opts.quote ?? null;
  const adding: [QueuedItem, Bytes?][] = [];
  if (apart) {
    adding.push([{ ...start(owner, dest, quote), ...batch, kind: 'words', body: caption }]);
    quote = null;
  }
  for (const [i, f] of files.entries()) {
    const item: QueuedFile = {
      ...start(owner, dest, i === 0 ? quote : null),
      ...batch,
      kind: 'file',
      mediaType: f.mediaType,
      name: f.name,
      size: f.data.size,
      ...(f.width && f.height ? { width: f.width, height: f.height } : {}),
      ...(i === 0 && caption && !apart ? { caption } : {}),
    };
    adding.push([item, { data: f.data, ...(f.uri ? { file: f.uri } : {}) }]);
  }
  return put(adding);
}

/**
 * Puts a voice note on its way. Resolves once it is safe, not once it is sent. On a phone it rejects if it can't be
 * kept, and then it isn't in the queue: whoever recorded it still has it.
 */
export async function enqueueNote(owner: string, dest: Destination, note: RecordedNote, opts: { mentions?: string[]; quote?: Queued['quote'] } = {}): Promise<void> {
  const item: QueuedNote = {
    ...start(owner, dest, opts.quote),
    kind: 'voice',
    mimeType: note.mimeType,
    durationMs: note.durationMs,
    waveform: note.waveform,
    mentions: opts.mentions ?? [],
  };
  await put([[item, { data: note.audio, ...(note.file ? { file: note.file } : {}) }]], Platform.OS !== 'web');
}

/** Shows them in their chat, writes each down and sends them in order. With `orNothing`, one that can't be written down isn't sent. */
async function put(adding: [QueuedItem, Bytes?][], orNothing = false): Promise<void> {
  set([...items, ...adding.map(([item]) => item)]);
  const saved = adding.map(async ([item, bytes]) => {
    try {
      if (bytes) await keepBytes(bytesName(item)!, bytes);
      await AsyncStorage.setItem(recordKey(item), JSON.stringify(item));
    } catch (e) {
      if (!orNothing) return replace(item.id, { volatile: true });
      set(items.filter((n) => n.id !== item.id));
      await forget(item).catch(() => {});
      throw e;
    }
    // Discarded while that was being written: it must not come back.
    if (!items.some((n) => n.id === item.id)) await forget(item).catch(() => {});
  });
  for (const [i, [item]] of adding.entries()) {
    const done = saved[i]!.catch(() => {}).then(() => void saves.delete(item.id));
    saves.set(item.id, done);
  }
  for (const [item] of adding) void drain(item.dest);
  await Promise.all(saved);
}

/** Tries one again now: «Reintentar». */
export function retryItem(id: string): void {
  const item = items.find((n) => n.id === id);
  if (!item) return;
  change(id, { state: 'waiting', problem: null });
  tryNow(item.dest);
}

/** Takes one out for good. One that arrives all the same (it was on its way), or had already, is deleted from the chat. */
export async function discardItem(id: string): Promise<void> {
  const item = items.find((n) => n.id === id);
  if (!item) return;
  set(items.filter((n) => n.id !== id));
  // A try whose answer was lost may have stored it.
  if (item.problem && session?.owner === item.owner) void deleteMessage(session.engine, id).catch(() => {});
  await forget(item);
}

/**
 * Sends what `owner` has waiting, from now until the returned function is called: what a closed app left, and what
 * they send meanwhile.
 */
export function startSendQueue(owner: string, engine: EngineAccess): () => void {
  const mine = { owner, engine };
  session = mine;
  const wake = () => {
    if (session !== mine) return;
    for (const dest of new Set(items.map((n) => n.dest))) tryNow(dest);
    void askOwed(mine).catch(() => {});
  };
  void load(owner)
    // Unreadable now, still on the device: read again the next time the app starts. What is sent meanwhile goes.
    .catch(() => {})
    .then(wake);
  const app = AppState.addEventListener('change', (s) => {
    if (s === 'active') wake();
  });
  const stopBack = connection.onBack(wake);
  const leaving = (e: BeforeUnloadEvent) => {
    // The browser asks before closing the page: what it couldn't keep would be lost.
    if (items.some((n) => n.owner === owner && (n.volatile || saves.has(n.id)))) e.preventDefault();
  };
  if (Platform.OS === 'web') {
    window.addEventListener('online', wake);
    window.addEventListener('beforeunload', leaving);
  }
  return () => {
    app.remove();
    stopBack();
    if (Platform.OS === 'web') {
      window.removeEventListener('online', wake);
      window.removeEventListener('beforeunload', leaving);
    }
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
  await AsyncStorage.multiRemove(await keysOf(`${OWED}${owner}:`));
}

const keysOf = async (prefix: string) => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(prefix));

async function load(owner: string): Promise<void> {
  const keys = await keysOf(`${PREFIX}${owner}:`);
  if (!keys.length) return;
  const kept = (await AsyncStorage.multiGet(keys)).flatMap(([, raw]) => readRecord(raw)).filter((n) => !items.some((x) => x.id === n.id));
  if (!kept.length) return;
  await openBytes(kept.flatMap((n) => bytesName(n) ?? []));
  const fresh = kept.filter((n) => !items.some((x) => x.id === n.id));
  set([...fresh, ...items].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
}

/** One record; an unreadable one is left out rather than losing the rest. */
function readRecord(raw: string | null): QueuedItem[] {
  if (!raw) return [];
  try {
    const { signedOut, ...item } = JSON.parse(raw) as QueuedItem & { signedOut?: boolean };
    // Written before 2026-12-24, when only voice notes waited, and one stopped when the sign-in ended.
    return [{ ...item, kind: item.kind ?? 'voice', ...(signedOut ? { state: 'waiting' } : {}) } as QueuedItem];
  } catch {
    return [];
  }
}

const replace = (id: string, patch: Partial<Queued>) => set(items.map((n) => (n.id === id ? { ...n, ...patch } : n)));

function change(id: string, patch: Partial<Queued>): void {
  replace(id, patch);
  const item = items.find((n) => n.id === id);
  if (!item || item.volatile) return;
  // Only how it is going: if it can't be written, it is tried again the next time all the same.
  AsyncStorage.setItem(recordKey(item), JSON.stringify(item)).then(() => {
    // Sent or discarded while that was being written: it must not come back.
    if (!items.some((n) => n.id === id)) void AsyncStorage.removeItem(recordKey(item)).catch(() => {});
  }, () => {});
}

async function forget(item: QueuedItem): Promise<void> {
  const name = bytesName(item);
  await AsyncStorage.removeItem(recordKey(item));
  if (name) await dropBytes(name);
}

function tryNow(dest: Destination): void {
  clearTimeout(timers.get(dest));
  timers.delete(dest);
  failures.delete(dest);
  void drain(dest);
}

async function drain(dest: Destination): Promise<void> {
  const mine = session;
  // A try already waiting its turn keeps it: what is sent next doesn't hurry the one before.
  if (!mine || busy.has(dest) || timers.has(dest)) return;
  busy.add(dest);
  let again = false;
  /** Stored, its agent not asked yet: more of the same batch may come after it. */
  let owed: { threadId: string; batch?: string } | null = null;
  try {
    while (session === mine) {
      const next = items.find((n) => n.dest === dest && n.owner === mine.owner && n.state === 'waiting');
      if (owed && !(next?.batch && next.batch === owed.batch)) {
        ask(mine, owed.threadId);
        owed = null;
      }
      if (!next) break;
      const saving = saves.get(next.id);
      if (saving) {
        await saving;
        continue;
      }
      const went = await attempt(next, mine);
      if (went === 'later') {
        again = items.some((n) => n.id === next.id);
        if (again) break;
      } else if (went) owed = { threadId: went.threadId, batch: next.batch };
    }
  } finally {
    if (owed && session === mine) ask(mine, owed.threadId);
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

/** One try: `later` when it has to wait and be tried again; else it is over, with the message whose agent is to be asked, if any. */
async function attempt(item: QueuedItem, mine: Session): Promise<'later' | ChatMessage | null> {
  // Another tab of the same browser has the same queue: gone from the device, that one sent it or discarded it.
  if (Platform.OS === 'web' && !item.volatile && (await AsyncStorage.getItem(recordKey(item)).catch(() => '?')) === null) {
    set(items.filter((n) => n.id !== item.id));
    await forget(item).catch(() => {});
    return null;
  }
  let stored: ChatMessage;
  try {
    stored = await send(item, mine.engine);
  } catch (e) {
    const refused = refusalOf(e, item);
    change(item.id, refused.final ? { state: 'failed', problem: refused.text } : { problem: refused.text });
    return refused.final ? null : 'later';
  }
  if (!items.some((n) => n.id === item.id)) {
    // Discarded while it was on its way.
    void deleteMessage(mine.engine, stored.id).catch(() => {});
    return null;
  }
  // Before it leaves the queue: closed in between, the app asks when it opens.
  if (item.kind !== 'voice') await AsyncStorage.setItem(owedKey(item.owner, stored.threadId), '1').catch(() => {});
  if (item.dest.startsWith('agent:')) knowAgentChat(stored.threadId, item.dest.slice('agent:'.length));
  for (const l of arrivals.get(item.dest) ?? []) l(stored);
  set(items.filter((n) => n.id !== item.id));
  // A note's words come after, on their own, and its answer: the engine's tick asks for them if this doesn't get there (voiceNotes.ts).
  if (item.kind === 'voice') void transcribeVoiceNote(mine.engine, stored.id).catch(() => {});
  // Left behind, it would be sent again when the app opens, and Ghostaff would answer that it has it.
  await forget(item).catch(() => {});
  return item.kind === 'voice' ? null : stored;
}

async function send(item: QueuedItem, engine: EngineAccess): Promise<ChatMessage> {
  const to = item.dest.slice(item.dest.indexOf(':') + 1);
  const toAgent = item.dest.startsWith('agent:');
  const common = { id: item.id, sender: item.owner, quote: item.quote?.id ?? null };
  if (item.kind === 'words') {
    const about = item.about;
    return withTimeout(
      WORDS_TIMEOUT_MS,
      sendWords(supabase, {
        ...common,
        body: item.body,
        to: toAgent ? { agentId: to } : { threadId: to },
        ...(!about ? {} : 'decisionId' in about ? { decisionId: about.decisionId } : about),
      }),
    );
  }
  const data = await readBytes(bytesName(item)!);
  if (!data) throw new LostBytes();
  if (item.kind === 'voice') {
    const note = { ...common, audio: data, mimeType: item.mimeType, durationMs: item.durationMs, waveform: item.waveform, mentions: item.mentions };
    return toAgent ? sendVoiceNote(engine, to, note) : sendVoiceNoteToThread(engine, to, note);
  }
  const file = { ...common, data, mediaType: item.mediaType, name: item.name, caption: item.caption, width: item.width, height: item.height };
  return toAgent ? sendFileToAgent(engine, to, file) : sendFileToThread(engine, to, file);
}

/**
 * Asks the agent to answer what was stored in a chat. The engine answers only what nobody has answered, so asking twice
 * is harmless: it is asked again when the app next wakes unless it was heard, and `quiet` then, as the chat said it once.
 */
function ask(mine: Session, threadId: string, quiet = false): void {
  const key = owedKey(mine.owner, threadId);
  asking.add(key);
  askAgent(mine.engine, threadId)
    .then(
      () => true,
      (e: unknown) => {
        if (!quiet) replyFailed(threadId, REPLY_FAILED);
        return isFinal(e);
      },
    )
    .then((heard) => (heard ? AsyncStorage.removeItem(key) : undefined))
    .catch(() => {})
    .finally(() => asking.delete(key));
}

async function askOwed(mine: Session): Promise<void> {
  const prefix = `${OWED}${mine.owner}:`;
  for (const key of await keysOf(prefix)) if (!asking.has(key) && session === mine) ask(mine, key.slice(prefix.length), true);
}

/**
 * Whether a failure is a refusal that trying again can't change: our own, by its code (the engine's, or a database
 * function's). Not a lost connection, a server that is down or busy, nor anything about the sign-in: those pass.
 */
function isFinal(e: unknown): boolean {
  const { code, status } = (e ?? {}) as { code?: unknown; status?: unknown };
  // This engine takes none of these.
  if (code === 'transcription_off' || code === 'files_off') return true;
  if (typeof status !== 'number' || status < 400 || status >= 500 || [401, 408, 429].includes(status)) return false;
  // `failed`: an answer that isn't the engine's (a proxy, an engine without that route yet). PGRST: the same of the
  // database's API. The other two: somebody else is signed in now, so it waits for its owner.
  return typeof code === 'string' && code !== '' && code !== 'failed' && !code.startsWith('PGRST') && code !== 'other_account' && code !== '28000';
}

/** What a failed try means: whether to stop trying, and what to tell the person. */
function refusalOf(e: unknown, item: QueuedItem): { final: boolean; text: string } {
  const { code, status } = (e ?? {}) as { code?: unknown; status?: unknown };
  const voice = item.kind === 'voice';
  const alone = voice || (item.kind === 'file' && isPhotoType(item.mediaType)) ? 'sola' : 'solo';
  if (e instanceof LostBytes) return { final: true, text: voice ? 'No encuentro la grabación en este dispositivo.' : 'No encuentro el archivo en este dispositivo.' };
  if (status === 429) return { final: false, text: `Has enviado ${voice ? 'muchas notas de voz' : 'muchos archivos'} en la última hora. Se enviará ${alone} en un rato.` };
  if (status === 401) return { final: false, text: `Tu sesión ha caducado. Si no se envía ${alone}, sal y vuelve a entrar.` };
  if (status === 413) return { final: true, text: voice ? 'La nota es demasiado larga.' : 'Pasa de 25 MB.' };
  if (status === 415) return { final: true, text: 'Este tipo de archivo no se puede enviar.' };
  if (isFinal(e)) return { final: true, text: describeError(e).text };
  return { final: false, text: `Aún no se ha podido enviar. Se enviará ${alone}.` };
}
