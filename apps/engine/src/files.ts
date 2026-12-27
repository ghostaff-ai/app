// Files in the chat, as in WhatsApp (docs/plans/ongoing/chat-like-whatsapp.md,
// phase 3): a photo, the camera or a document, in General or a chat with an
// agent. The engine stores it in the private bucket `documents`
// (supabase/migrations/20261128140000_chat_files.sql) at
// <org>/<thread>/<message>/<name>, writes the person's message with a
// `document` part (and its caption), and lets the agent answer as it would a
// text: in an agent's chat its agent; in General only those @mentioned. The
// agent sees a photo it is asked about (JPEG, the app sends photos as JPEG),
// reads a PDF it is asked about, and any other file as a line naming it
// (withFiles in chat.ts). The bytes are never logged.

import { randomUUID } from 'node:crypto';
import { CHAT_FILE_TYPES, type ChatMessage, type DocumentPart, MAX_CHAT_FILE_BYTES, type MessagePart } from '@ghostaff/shared';
import { messageFromRow } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type ChatAgent, type ChatDeps, replyInThread } from './chat';
import { Refusal } from './connections';
import { NoteLimiter, readAtMost } from './transcribe';

export const FILES_BUCKET = 'documents';

/** Up to 25 MB, the bucket's own limit; what people send in a chat. One rule with the app (chatFiles.ts). */
export const ACCEPTED = CHAT_FILE_TYPES;
export const MAX_FILE_BYTES = MAX_CHAT_FILE_BYTES;

export interface FileStore {
  put(path: string, bytes: Uint8Array, mediaType: string): Promise<void>;
  get(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
  /**
   * Writes the person's message, signed with their name in the organisation. `passedOn`: whether it was shared or
   * sent from outside the app, so its words may not be the person's own (messages.passed_on).
   */
  addMessage(m: { id: string; threadId: string; orgId: string; userId: string; passedOn: boolean; parts: MessagePart[] }): Promise<ChatMessage>;
  quotePart(messageId: string, threadId: string): Promise<MessagePart | null>;
  /** The message with that id, or null: a file sent again was stored already. */
  message(id: string): Promise<ChatMessage | null>;
}

export interface FileDeps {
  chat: ChatDeps;
  files?: FileStore;
  /** 60 files an hour per person. */
  limiter: NoteLimiter;
}

export const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/** A file name safe as the last part of a path: no slashes or control characters, at most 120 characters, its extension kept. */
export function safeName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.normalize('NFC').replace(/[\/\\\u0000-\u001f\u007f]/g, '_').trim() : '';
  if (!name || name === '.' || name === '..') return 'archivo';
  if (name.length <= 120) return name;
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : '';
  return name.slice(0, 120 - ext.length) + ext;
}

/**
 * The name as a storage key: Supabase Storage takes only plain characters in a
 * path, so accents go and anything else becomes «-» («Presupuesto
 * cartelería.pdf» → «Presupuesto-carteleria.pdf»). The part keeps the real name.
 */
export function keyName(name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return plain && plain !== '.' && plain !== '..' ? plain : 'archivo';
}

export const sizeOf = (raw: unknown) => {
  const n = typeof raw === 'string' && /^\d{1,5}$/.test(raw) ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** A file as it arrives: its bytes, and what goes with it. */
export interface IncomingFile {
  contentType: string | undefined;
  contentLength: string | undefined;
  body: ReadableStream<Uint8Array> | null;
  name: unknown;
  caption?: unknown;
  quote?: unknown;
  width?: unknown;
  height?: unknown;
  /** The message's id, made by the phone (`?id=<uuid>`): the same file sent again is stored once. Older apps send none. */
  id?: unknown;
}

/**
 * Refuses what one person's app kept to send when somebody else is signed in by the time it arrives
 * (`?sender=<user id>`): a phone's queue never speaks as the next person. Older apps don't say.
 */
export function sameSender(userId: string, sender: unknown): void {
  if (sender !== undefined && sender !== userId) throw new Refusal(409, 'other_account', 'someone else is signed in');
}

/**
 * Stores a file sent to a chat the person may write in and writes their message.
 *
 * Without an id (the apps before the queue) the agent answers before this does, once both are written; Cloud Run
 * keeps the CPU only while the request is open. With one, it answers as soon as the file is stored and the app asks
 * for the reply itself, as it does for words: a phone that had to wait out a long reply would take it for a failure
 * and send the file again.
 */
export async function sendFile(deps: FileDeps, userId: string, threadId: unknown, file: IncomingFile, accessToken?: string): Promise<{ message: ChatMessage; replied: boolean }> {
  if (!isUuid(threadId)) throw new Refusal(400, 'bad_request', 'thread must be a uuid');
  const thread = await deps.chat.chat.thread(threadId);
  const level = thread ? await deps.chat.chat.threadLevelFor(thread.id, userId) : 'none';
  if (!thread || level === 'none') throw new Refusal(404, 'not_found', 'thread not found');
  if (level !== 'talk') throw new Refusal(403, 'not_allowed', 'you may not write in this conversation');
  const message = await storeFile(deps, userId, thread.orgId, async () => thread.id, file);
  if (file.id !== undefined) return { message, replied: false };
  const { replied } = await replyInThread(deps.chat, userId, thread.id, accessToken);
  return { message, replied };
}

/** Stores a file sent to an agent in its chat, opening it if nobody has written there yet; the app asks for the reply. */
export async function sendFileToAgent(deps: FileDeps, userId: string, agentId: unknown, file: IncomingFile): Promise<{ message: ChatMessage; replied: boolean }> {
  const agent = await talkableAgent(deps, userId, agentId);
  if (file.id === undefined) throw new Refusal(400, 'bad_request', 'id is required');
  return { message: await storeFile(deps, userId, agent.orgId, () => deps.chat.chat.agentChat(agent.id), file), replied: false };
}

async function storeFile(deps: FileDeps, userId: string, orgId: string, threadOf: () => Promise<string>, file: IncomingFile): Promise<ChatMessage> {
  const store = deps.files;
  if (!store) throw new Refusal(503, 'files_off', 'files are not configured on this engine');
  if (file.id !== undefined && !isUuid(file.id)) throw new Refusal(400, 'bad_request', 'id must be a uuid');
  const already = file.id ? await store.message(file.id) : null;
  if (already) {
    // Sent again because the first answer never reached the phone.
    if (already.authorUserId !== userId || already.threadId !== (await threadOf())) throw new Refusal(409, 'id_taken', 'that id is another message');
    return already;
  }
  const mediaType = (file.contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (!ACCEPTED.test(mediaType)) throw new Refusal(415, 'unsupported', 'this kind of file is not accepted');
  if (Number(file.contentLength) > MAX_FILE_BYTES) throw new Refusal(413, 'too_large', 'file over 25 MB');
  if (!deps.limiter.take(userId)) throw new Refusal(429, 'too_many', 'too many files in the last hour');
  try {
    return await storeNew(deps, store, userId, orgId, await threadOf(), mediaType, file);
  } catch (e) {
    // A database that is down must not use up the hour's files while the phone tries again.
    if (!(e instanceof Refusal)) deps.limiter.giveBack(userId);
    throw e;
  }
}

async function storeNew(deps: FileDeps, store: FileStore, userId: string, orgId: string, threadId: string, mediaType: string, file: IncomingFile): Promise<ChatMessage> {
  const bytes = await readAtMost(file.body, MAX_FILE_BYTES, () => new Refusal(413, 'too_large', 'file over 25 MB'));
  if (bytes.byteLength === 0) throw new Refusal(400, 'bad_request', 'no file');

  const id = isUuid(file.id) ? file.id : randomUUID();
  const name = safeName(file.name);
  const path = `${orgId}/${threadId}/${id}/${keyName(name)}`;
  const caption = typeof file.caption === 'string' ? file.caption.trim().slice(0, 8000) : '';
  const quote = isUuid(file.quote) ? await store.quotePart(file.quote, threadId) : null;
  const width = sizeOf(file.width);
  const height = sizeOf(file.height);
  const part: DocumentPart = { type: 'document', path, mediaType, name, size: bytes.byteLength, ...(width && height ? { width, height } : {}) };
  await store.put(path, bytes, mediaType);
  let message: ChatMessage;
  try {
    message = await store.addMessage({
      id,
      threadId,
      orgId,
      userId,
      passedOn: false,
      parts: [...(quote ? [quote] : []), part, ...(caption ? [{ type: 'text' as const, text: caption }] : [])],
    });
  } catch (e) {
    // The error may be only of the answer, or of a second try of the same file: then the message is there, and its
    // file with it. If that can't be told, the file stays: one nobody points to does less harm than a message without it.
    const written = await store.message(id).catch(() => undefined);
    if (written && written.authorUserId === userId) return written;
    if (written === null) await store.remove(path).catch(() => {});
    throw e;
  }
  await deps.chat.chat.touchThread(threadId);
  return message;
}

/** The database's refusal of a person's message, once they took back their permission for the AI (20261227100000_withdraw_ai_consent.sql), as one; any other error as it was. */
export const refusedMessage = (error: { code?: string }): unknown =>
  error.code === '42501' ? new Refusal(403, 'ai_consent_withdrawn', 'they took back their permission for the AI') : error;

/** The agent, when the person may talk to it; a 404 when they can't see it, a 403 when they may only read. */
export async function talkableAgent(deps: FileDeps, userId: string, agentId: unknown): Promise<ChatAgent> {
  if (!isUuid(agentId)) throw new Refusal(400, 'bad_request', 'agent must be a uuid');
  const agent = await deps.chat.chat.agent(agentId);
  // An agent the person can't see is as unknown as a missing one.
  const level = agent ? await deps.chat.chat.levelFor(agent.id, userId) : 'none';
  if (!agent || level === 'none') throw new Refusal(404, 'not_found', 'agent not found');
  if (level !== 'talk') throw new Refusal(403, 'not_allowed', 'you may not talk to this agent');
  return agent;
}

const MESSAGE_COLUMNS = 'id, thread_id, author_kind, author_user, author_agent, author_name, parts, state, steps, created_at';

export function supabaseFileStore(admin: SupabaseClient): FileStore {
  const bucket = () => admin.storage.from(FILES_BUCKET);
  return {
    async put(path, bytes, mediaType) {
      // The path holds the message's id: what is there is an earlier try of the same file, perhaps cut short.
      const { error } = await bucket().upload(path, bytes, { contentType: mediaType, upsert: true });
      if (error) throw error;
    },
    async get(path) {
      const { data, error } = await bucket().download(path);
      if (error || !data) throw error ?? new Error('file missing');
      return new Uint8Array(await data.arrayBuffer());
    },
    async remove(path) {
      const { error } = await bucket().remove([path]);
      if (error) throw error;
    },
    async addMessage(m) {
      const { data: member, error: memberError } = await admin.from('memberships').select('display_name').eq('org_id', m.orgId).eq('user_id', m.userId).maybeSingle();
      if (memberError) throw memberError;
      const { data, error } = await admin
        .from('messages')
        .insert({ id: m.id, thread_id: m.threadId, org_id: m.orgId, author_kind: 'person', author_user: m.userId, author_name: (member?.display_name as string | undefined) ?? '', passed_on: m.passedOn, parts: m.parts })
        .select(MESSAGE_COLUMNS)
        .single();
      if (error) throw refusedMessage(error);
      return messageFromRow(data);
    },
    async quotePart(messageId, threadId) {
      const { data, error } = await admin.rpc('quote_part', { target_message: messageId, target_thread: threadId });
      if (error) throw error;
      return (data as MessagePart | null) ?? null;
    },
    async message(id) {
      const { data, error } = await admin.from('messages').select(MESSAGE_COLUMNS).eq('id', id).maybeSingle();
      if (error) throw error;
      return data ? messageFromRow(data) : null;
    },
  };
}
