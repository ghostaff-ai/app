// Voice notes in the chat (docs/plans/ongoing/voice.md), as in WhatsApp: a
// person records an audio in their own chat with an agent and sends it; it is
// kept so it can be played back, and its transcript is what the agent reads.
// The agent answers in text.
//
// Two calls, so the person sees the note at once and Cloud Run keeps the CPU
// while the slow part runs (it does only while a request is open):
//   1. POST /agents/:id/voice-notes stores the audio in the private bucket
//      (supabase/migrations/20261124500000_voice_notes.sql), writes the message
//      with its transcription «pending» and answers with it.
//   2. POST /voice-notes/:id/transcribe turns it into text (transcribe.ts),
//      puts the text in the message and lets the agent answer. The app calls it
//      right after the first, and again as «Reintentar» when it failed. When
//      that call never comes, the tick makes it (transcribeLeftBehind).
// Neither the audio nor the transcript is ever logged.

import { randomUUID } from 'node:crypto';
import { type ChatMessage, isVoicePart, type MessagePart, type VoicePart, waveformFromDigits } from '@ghostaff/shared';
import { messageFromRow } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type ChatDeps, replyInThread } from './chat';
import { Refusal } from './connections';
import { refusedMessage } from './files';
import { log } from './log';
import { audioType, type NoteLimiter, readAudio, type Transcriber } from './transcribe';
import { AGENTS_MAY_WORK, workingOrg } from './openOrgs';

export const BUCKET = 'voice-notes';

/** The bucket and the person's messages, with the service role. */
export interface VoiceNoteStore {
  putAudio(path: string, audio: Uint8Array, mimeType: string): Promise<void>;
  getAudio(path: string): Promise<Uint8Array>;
  removeAudio(path: string): Promise<void>;
  /**
   * Writes the person's message holding the note, signed with their name in
   * the organisation; `mentions` («@Finanzas»), when it was tagged, as a text
   * part before it. `passedOn`: whether it came from outside the app, so the voice may be anybody's (messages.passed_on).
   */
  addVoiceNote(note: { id: string; threadId: string; orgId: string; userId: string; part: VoicePart; passedOn: boolean; mentions?: string; quote?: MessagePart }): Promise<ChatMessage>;
  /** The quote of a message of that chat, as post_message writes it; null when it isn't one. */
  quotePart(messageId: string, threadId: string): Promise<MessagePart | null>;
  /** Deletes the member's own message for everyone; its voice note's path, if it had one. */
  deleteMessageOf(messageId: string, userId: string): Promise<string | null>;
  message(id: string): Promise<ChatMessage | null>;
  /** Keeps how a transcription goes; nothing on a note already transcribed (two may run at once) or deleted. */
  setParts(id: string, parts: ChatMessage['parts']): Promise<void>;
  /** Notes recorded in the app, written from `since` to `until` and still «pending», oldest first: nobody asked for their transcript. */
  leftBehind(since: Date, until: Date, limit: number): Promise<{ id: string; userId: string }[]>;
}

export interface VoiceNoteDeps {
  chat: ChatDeps;
  /** Without it, or without a transcriber, there are no voice notes. */
  voice?: VoiceNoteStore;
  /** Off when the engine has no Google Cloud project to bill (local work). */
  transcriber?: Transcriber;
  /** 30 notes an hour per person by default (transcribe.ts). */
  limiter: NoteLimiter;
  /** Files sent in the chat (files.ts): a deleted message's file goes too. */
  files?: { remove(path: string): Promise<void> };
}

const off = () => new Refusal(503, 'transcription_off', 'voice notes are not configured on this engine');

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/** Ten minutes is the app's limit; a little more for the recorder's rounding. */
const MAX_DURATION_MS = 11 * 60_000;

/** The app's measure of the note, if it is a sensible one. */
function durationOf(raw: unknown): number | null {
  const ms = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
  return ms > 0 && ms <= MAX_DURATION_MS ? ms : null;
}

const EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
};

/** A voice note as it arrives: the audio, its length and the agents it is for (general-chat.md, decision 6). */
export interface IncomingNote {
  contentType: string | undefined;
  contentLength: string | undefined;
  body: ReadableStream<Uint8Array> | null;
  durationMs: unknown;
  /** Agents tagged before recording: ids, written as «@Name» before the note. */
  mentions?: unknown[];
  /** How loud it was, one digit per level (`?waveform=0379…`): the bubble draws it. */
  waveform?: unknown;
  /** The message of the same chat it replies to (`?quote=<id>`), quoted before it. */
  quote?: unknown;
  /** The message's id, made by the phone (`?id=<uuid>`): the same note sent again is stored once. Older apps send none. */
  id?: unknown;
}

/**
 * Stores a voice note to `agentId` in its chat, opening the chat if nobody has
 * written in it yet, and returns the message, still to be transcribed.
 */
export async function sendVoiceNote(deps: VoiceNoteDeps, userId: string, agentId: unknown, note: IncomingNote): Promise<ChatMessage> {
  if (!isUuid(agentId)) throw new Refusal(400, 'bad_request', 'agent must be a uuid');
  const agent = await deps.chat.chat.agent(agentId);
  if (!agent) throw new Refusal(404, 'not_found', 'agent not found');
  if ((await deps.chat.chat.levelFor(agent.id, userId)) !== 'talk') throw new Refusal(403, 'not_allowed', 'you may not talk to this agent');
  return storeNote(deps, userId, agent.orgId, () => deps.chat.chat.agentChat(agent.id), note);
}

/**
 * Stores a voice note in a chat the person may write in, by its id: General,
 * the people's chat (general-chat.md), or an agent's.
 */
export async function sendVoiceNoteToThread(deps: VoiceNoteDeps, userId: string, threadId: unknown, note: IncomingNote): Promise<ChatMessage> {
  if (!isUuid(threadId)) throw new Refusal(400, 'bad_request', 'thread must be a uuid');
  const thread = await deps.chat.chat.thread(threadId);
  // A chat the person can't see is as unknown as a missing one.
  const level = thread ? await deps.chat.chat.threadLevelFor(thread.id, userId) : 'none';
  if (!thread || level === 'none') throw new Refusal(404, 'not_found', 'thread not found');
  if (level !== 'talk') throw new Refusal(403, 'not_allowed', 'you may not write in this conversation');
  const message = await storeNote(deps, userId, thread.orgId, async () => thread.id, note);
  // Nothing asks for a reply until it is transcribed, and only if someone spoke: the others in General are told now.
  if (!thread.agentId) deps.chat.afterPersonWrite?.();
  return message;
}

/** «@Finanzas @Redes»: the organisation's agents among `ids`, by name; unknown ids are left out. */
async function mentionText(deps: VoiceNoteDeps, orgId: string, ids: unknown[] | undefined): Promise<string> {
  const wanted = new Set((ids ?? []).filter(isUuid));
  if (wanted.size === 0) return '';
  const agents = await deps.chat.chat.orgAgents(orgId);
  return agents
    .filter((a) => wanted.has(a.id))
    .map((a) => `@${a.name}`)
    .join(' ');
}

async function storeNote(deps: VoiceNoteDeps, userId: string, orgId: string, threadOf: () => Promise<string>, note: IncomingNote): Promise<ChatMessage> {
  const { voice, transcriber } = deps;
  if (!voice || !transcriber) throw off();
  const mimeType = audioType(note.contentType);
  if (note.id !== undefined && !isUuid(note.id)) throw new Refusal(400, 'bad_request', 'id must be a uuid');
  const already = note.id ? await voice.message(note.id) : null;
  if (already) {
    // Sent again because the first answer never reached the phone.
    if (already.authorUserId !== userId || already.threadId !== (await threadOf())) throw new Refusal(409, 'id_taken', 'that id is another message');
    return already;
  }
  // After access and the type, before the body is read: a runaway client costs nothing.
  if (!deps.limiter.take(userId)) throw new Refusal(429, 'too_many', 'too many voice notes in the last hour');
  try {
    return await storeNew(deps, voice, userId, orgId, threadOf, note, mimeType);
  } catch (e) {
    // A database that is down must not use up the hour's notes while the phone tries again.
    if (!(e instanceof Refusal)) deps.limiter.giveBack(userId);
    throw e;
  }
}

async function storeNew(deps: VoiceNoteDeps, voice: VoiceNoteStore, userId: string, orgId: string, threadOf: () => Promise<string>, note: IncomingNote, mimeType: string): Promise<ChatMessage> {
  const audio = await readAudio(note);
  const tagged = await mentionText(deps, orgId, note.mentions);

  const threadId = await threadOf();
  const quote = isUuid(note.quote) ? await voice.quotePart(note.quote, threadId) : null;
  const waveform = waveformFromDigits(note.waveform);
  const message = await keepNote(voice, {
    userId,
    orgId,
    threadId,
    audio,
    mimeType,
    durationMs: durationOf(note.durationMs),
    passedOn: false,
    ...(isUuid(note.id) ? { id: note.id } : {}),
    ...(waveform ? { waveform } : {}),
    ...(tagged ? { mentions: tagged } : {}),
    ...(quote ? { quote } : {}),
  });
  await deps.chat.chat.touchThread(threadId);
  return message;
}

/**
 * Stores the audio and writes the person's message holding it, still to be
 * transcribed: a note recorded in the app, or one that came by WhatsApp
 * (channels/inbox.ts). The audio goes if the message wasn't written.
 */
export async function keepNote(
  voice: VoiceNoteStore,
  n: { id?: string; userId: string; orgId: string; threadId: string; audio: Uint8Array; mimeType: string; durationMs: number | null; passedOn: boolean; waveform?: number[]; mentions?: string; quote?: MessagePart },
): Promise<ChatMessage> {
  const id = n.id ?? randomUUID();
  const path = `${n.orgId}/${n.threadId}/${id}.${EXTENSIONS[n.mimeType] ?? 'audio'}`;
  await voice.putAudio(path, n.audio, n.mimeType);
  try {
    return await voice.addVoiceNote({
      id,
      threadId: n.threadId,
      orgId: n.orgId,
      userId: n.userId,
      passedOn: n.passedOn,
      part: {
        type: 'voice',
        path,
        mediaType: n.mimeType,
        durationMs: n.durationMs,
        transcription: 'pending',
        ...(n.waveform ? { waveform: n.waveform } : {}),
      },
      ...(n.mentions ? { mentions: n.mentions } : {}),
      ...(n.quote ? { quote: n.quote } : {}),
    });
  } catch (e) {
    // The error may be only of the answer, or of a second copy of the same note: then the message is there, and its
    // audio with it. If that can't be told, the audio stays: one nobody points to does less harm than a silent note.
    const written = await voice.message(id).catch(() => undefined);
    if (written && written.authorUserId === n.userId) return written;
    if (written === null) await voice.removeAudio(path).catch(() => {});
    throw e;
  }
}

/**
 * Transcribes the person's own voice note and, when someone spoke, lets the
 * agent answer it. A note already transcribed is left as it is.
 */
export async function transcribeVoiceNote(
  deps: Omit<VoiceNoteDeps, 'limiter'>,
  userId: string,
  messageId: unknown,
  accessToken?: string,
): Promise<{ transcription: VoicePart['transcription']; replied: boolean }> {
  if (!isUuid(messageId)) throw new Refusal(400, 'bad_request', 'message must be a uuid');
  if (!deps.voice || !deps.transcriber) throw off();
  const message = await deps.voice.message(messageId);
  // Someone else's message is as unknown as a missing one.
  if (!message || message.authorKind !== 'person' || message.authorUserId !== userId) throw new Refusal(404, 'not_found', 'voice note not found');
  const before = message.parts.find(isVoicePart)?.transcription;
  if (before === 'done' || before === 'empty') return { transcription: before, replied: false };
  const transcription = await transcribeMessage(deps, message);
  // An imported note is history: nobody answers it (chat-import.md).
  if (transcription !== 'done' || message.importKey) return { transcription, replied: false };
  const { replied } = await replyInThread(deps.chat, userId, message.threadId, accessToken);
  return { transcription, replied };
}

/**
 * Puts a voice note's transcript in its message, without an answer: the
 * caller decides when the agent answers. A note already transcribed is left as
 * it is; a failure marks it «failed» and throws.
 */
export async function transcribeMessage(deps: Omit<VoiceNoteDeps, 'limiter'>, message: ChatMessage): Promise<VoicePart['transcription']> {
  const { voice, transcriber } = deps;
  if (!voice || !transcriber) throw off();
  const part = message.parts.find(isVoicePart);
  if (!part) throw new Refusal(400, 'bad_request', 'not a voice note');
  if (part.transcription === 'done' || part.transcription === 'empty') return part.transcription;

  // The mentions written before the note stay before it; the transcript goes after it.
  const before = message.parts.slice(0, message.parts.indexOf(part));
  const set = (transcription: VoicePart['transcription'], text?: string) =>
    voice.setParts(message.id, [...before, { ...part, transcription }, ...(text ? [{ type: 'text', text }] : [])]);
  // A retry shows «Transcribiendo…» again while it runs.
  if (part.transcription === 'failed') await set('pending');
  let text: string;
  try {
    text = await transcriber.transcribe(await voice.getAudio(part.path), part.mediaType, { history: !!message.importKey });
  } catch (e) {
    await set('failed');
    throw e instanceof Refusal ? e : new Refusal(502, 'provider_unavailable', 'the note could not be transcribed');
  }
  if (!text) {
    await set('empty');
    return 'empty';
  }
  await set('done', text);
  return 'done';
}

/** Past this, a note still «pending» has no call working on it: one takes up to two minutes, and a busy model's retries one more. */
export const LEFT_BEHIND_MS = 5 * 60_000;
/** Older than this, a late answer would only surprise; the app still offers «Reintentar». */
const LEFT_BEHIND_MAX_MS = 48 * 3_600_000;
/** One a tick: it can take minutes, the steps after it wait, and a tick has five before the next one starts. */
const LEFT_BEHIND_BATCH = 1;

/**
 * The tick's net for notes whose second call never came (the phone lost its connection or locked, or storing the note
 * answered an error after writing it): transcribed as if the app had asked, and answered if nothing written after it was
 * already (waitingRuns); else the agent reads it with the next message. In General nothing
 * on screen says one is missing, and the day's summary would leave it out. One that fails is marked «failed» and not
 * taken again; one being retried from the app at that moment may be transcribed twice, and the first transcript stays.
 */
export async function transcribeLeftBehind(deps: Omit<VoiceNoteDeps, 'limiter'>, now = new Date()): Promise<number> {
  if (!deps.voice || !deps.transcriber) return 0;
  const left = await deps.voice.leftBehind(new Date(now.getTime() - LEFT_BEHIND_MAX_MS), new Date(now.getTime() - LEFT_BEHIND_MS), LEFT_BEHIND_BATCH);
  let done = 0;
  for (const { id, userId } of left) {
    try {
      const { transcription } = await transcribeVoiceNote(deps, userId, id);
      log.info('engine.voice.leftBehind.transcribed', { messageId: id, transcription });
      done++;
    } catch (e) {
      log.warn('engine.voice.leftBehind.failed', { messageId: id, error: e });
    }
  }
  return done;
}

const MESSAGE_COLUMNS = 'id, thread_id, author_kind, author_user, author_agent, author_name, parts, state, steps, import_key, created_at';

export function supabaseVoiceNoteStore(admin: SupabaseClient): VoiceNoteStore {
  const bucket = () => admin.storage.from(BUCKET);
  return {
    async putAudio(path, audio, mimeType) {
      // Over an earlier try's own audio: the path ends in the note's id, and an id already used never gets here.
      const { error } = await bucket().upload(path, audio, { contentType: mimeType, upsert: true });
      if (error) throw error;
    },
    async getAudio(path) {
      const { data, error } = await bucket().download(path);
      if (error || !data) throw error ?? new Error('voice note audio missing');
      return new Uint8Array(await data.arrayBuffer());
    },
    async removeAudio(path) {
      const { error } = await bucket().remove([path]);
      if (error) throw error;
    },
    async addVoiceNote(note) {
      const { data: member, error: memberError } = await admin
        .from('memberships')
        .select('display_name')
        .eq('org_id', note.orgId)
        .eq('user_id', note.userId)
        .maybeSingle();
      if (memberError) throw memberError;
      const { data, error } = await admin
        .from('messages')
        .insert({
          id: note.id,
          thread_id: note.threadId,
          org_id: note.orgId,
          author_kind: 'person',
          author_user: note.userId,
          author_name: (member?.display_name as string | undefined) ?? '',
          passed_on: note.passedOn,
          parts: [...(note.quote ? [note.quote] : []), ...(note.mentions ? [{ type: 'text', text: note.mentions }] : []), note.part],
        })
        .select(MESSAGE_COLUMNS)
        .single();
      if (error) throw refusedMessage(error);
      return messageFromRow(data);
    },
    async message(id) {
      const { data, error } = await admin.from('messages').select(MESSAGE_COLUMNS).eq('id', id).maybeSingle();
      if (error) throw error;
      return data ? messageFromRow(data) : null;
    },
    async quotePart(messageId, threadId) {
      const { data, error } = await admin.rpc('quote_part', { target_message: messageId, target_thread: threadId });
      if (error) throw error;
      return (data as MessagePart | null) ?? null;
    },
    async deleteMessageOf(messageId, userId) {
      const { data, error } = await admin.rpc('delete_message_of', { target_message: messageId, member: userId });
      if (error) {
        if (error.code === 'P0002') throw new Refusal(404, 'not_found', 'message not found');
        throw error;
      }
      return (data as string | null) ?? null;
    },
    async setParts(id, parts) {
      const { error } = await admin
        .from('messages')
        .update({ parts })
        .eq('id', id)
        .is('deleted_at', null)
        .not('parts', 'cs', JSON.stringify([{ type: 'voice', transcription: 'done' }]));
      if (error) throw error;
    },
    async leftBehind(since, until, limit) {
      const { data, error } = await admin
        .from('messages')
        .select(`id, author_user, ${workingOrg('messages')}`)
        .is(...AGENTS_MAY_WORK)
        .eq('author_kind', 'person')
        .not('author_user', 'is', null)
        // An imported note is its importer's to retry; one from WhatsApp or Instagram is its channel's (channels/inbox.ts).
        .is('import_key', null)
        .eq('passed_on', false)
        .is('deleted_at', null)
        .contains('parts', JSON.stringify([{ type: 'voice', transcription: 'pending' }]))
        .gte('created_at', since.toISOString())
        .lte('created_at', until.toISOString())
        .order('created_at')
        .limit(limit);
      if (error) throw error;
      return data.map((m) => ({ id: m.id as string, userId: m.author_user as string }));
    },
  };
}

/**
 * Deletes the person's own message for everyone (chat-like-whatsapp.md, phase
 * 2): its words go, «Se eliminó este mensaje» stays, and its audio, if it was a
 * voice note, leaves the bucket.
 */
export async function deleteMessage(deps: VoiceNoteDeps, userId: string, messageId: unknown): Promise<{ deleted: true }> {
  if (!isUuid(messageId)) throw new Refusal(400, 'bad_request', 'message must be a uuid');
  if (!deps.voice) throw off();
  const stored = await deps.voice.deleteMessageOf(messageId, userId);
  // «documents:<path>» or «voice-notes:<path>» (a bare path is a voice note's).
  const [bucket, path] = stored?.includes(':') ? [stored.slice(0, stored.indexOf(':')), stored.slice(stored.indexOf(':') + 1)] : ['voice-notes', stored];
  if (path && bucket === 'documents') await deps.files?.remove(path).catch(() => {});
  else if (path) await deps.voice.removeAudio(path).catch(() => {});
  return { deleted: true };
}
