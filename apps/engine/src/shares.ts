// What a person shares from another app to an agent (docs/plans/ongoing/
// share-sheet.md): the iPhone's share sheet sends, in one multipart request,
// a comment (with any shared link or text after it) and up to ten files. Each
// file becomes its own message in the agent's chat, as a file sent in the chat
// does (one document per message: deleting it deletes its file), the comment
// the caption of the first; with no files the comment is one text message.
// Then the agent answers once, so ten photos don't start ten replies. The chat
// is opened if it isn't yet, as a voice note opens it. The bytes are never logged.

import { randomUUID } from 'node:crypto';
import type { ChatMessage, DocumentPart, MessagePart } from '@ghostaff/shared';
import { type ChatAgent, replyInThread } from './chat';
import { Refusal } from './connections';
import { ACCEPTED, type FileDeps, isUuid, keyName, MAX_FILE_BYTES, safeName, sizeOf } from './files';
import { readAtMost } from './transcribe';

/** At most ten files in one share. */
export const MAX_SHARE_FILES = 10;
/** The files together, as one file in the chat may be. */
export const MAX_SHARE_BYTES = MAX_FILE_BYTES;
/** Room for the multipart's own headers and the comment, over the files. */
const BODY_SLACK_BYTES = 1024 * 1024;
const MAX_TEXT = 8000;

export interface IncomingShare {
  contentType: string | undefined;
  contentLength: string | undefined;
  body: ReadableStream<Uint8Array> | null;
}

export interface SharedFile {
  bytes: Uint8Array;
  mediaType: string;
  name: string;
  width?: number;
  height?: number;
}

const tooLarge = () => new Refusal(413, 'too_large', 'what is shared is over 25 MB');

/** `sizes`: a JSON list, one per file in order, of `[width, height]` for a photo or null. */
function sizesOf(raw: FormDataEntryValue | null): ([number, number] | null)[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.map((x) => {
      if (!Array.isArray(x) || x.length !== 2) return null;
      const w = sizeOf(String(x[0]));
      const h = sizeOf(String(x[1]));
      return w && h ? [w, h] : null;
    });
  } catch {
    return [];
  }
}

async function readShare(share: IncomingShare): Promise<Delivery> {
  const contentType = share.contentType ?? '';
  if (!/^multipart\/form-data;/i.test(contentType)) throw new Refusal(415, 'unsupported', 'a share is multipart/form-data');
  if (Number(share.contentLength) > MAX_SHARE_BYTES + BODY_SLACK_BYTES) throw tooLarge();
  const raw = await readAtMost(share.body, MAX_SHARE_BYTES + BODY_SLACK_BYTES, tooLarge);
  let form: FormData;
  try {
    form = await new Response(new Blob([raw as Uint8Array<ArrayBuffer>]), { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    throw new Refusal(400, 'bad_request', 'the share could not be read');
  }
  // Multipart sends line breaks as CRLF; the chat keeps them as \n.
  const rawText = form.get('text');
  const text = typeof rawText === 'string' ? rawText.replace(/\r\n?/g, '\n').trim().slice(0, MAX_TEXT) : '';
  const entries = form.getAll('file');
  if (entries.length > MAX_SHARE_FILES) throw new Refusal(413, 'too_many_files', `at most ${MAX_SHARE_FILES} files in one share`);
  const sizes = sizesOf(form.get('sizes'));
  const files: SharedFile[] = [];
  let total = 0;
  for (const [i, entry] of entries.entries()) {
    if (typeof entry === 'string') throw new Refusal(400, 'bad_request', 'a file part has no file');
    const mediaType = entry.type.split(';')[0]!.trim().toLowerCase();
    if (!ACCEPTED.test(mediaType)) throw new Refusal(415, 'unsupported', 'this kind of file is not accepted');
    const bytes = new Uint8Array(await entry.arrayBuffer());
    if (bytes.byteLength === 0) throw new Refusal(400, 'bad_request', 'an empty file');
    total += bytes.byteLength;
    if (total > MAX_SHARE_BYTES) throw tooLarge();
    const size = sizes[i];
    files.push({ bytes, mediaType, name: safeName(entry.name), ...(size ? { width: size[0], height: size[1] } : {}) });
  }
  if (!files.length && !text) throw new Refusal(400, 'bad_request', 'nothing was shared');
  return { text, files };
}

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

/** What arrives for an agent's chat from outside it: a comment and files, already read and checked. */
export interface Delivery {
  text: string;
  files: SharedFile[];
}

/**
 * Writes a delivery into the agent's chat as the person's messages, one per
 * file with the comment on the first, or the comment alone; opens the chat if
 * it isn't yet. The agent's answer is the caller's: a share answers at once, a
 * WhatsApp message once its batch is in (channels/inbox.ts). Kept as passed on:
 * a share or a forward reads as the person's own words and may be anybody's.
 */
export async function deliverToAgent(deps: FileDeps, userId: string, agent: ChatAgent, { text, files }: Delivery): Promise<{ threadId: string; messages: ChatMessage[] }> {
  const store = deps.files;
  if (!store) throw new Refusal(503, 'files_off', 'files are not configured on this engine');
  const threadId = await deps.chat.chat.agentChat(agent.id);
  const messages: ChatMessage[] = [];
  const caption: MessagePart[] = text ? [{ type: 'text', text }] : [];
  for (const [i, file] of files.entries()) {
    const id = randomUUID();
    const path = `${agent.orgId}/${threadId}/${id}/${keyName(file.name)}`;
    const part: DocumentPart = {
      type: 'document',
      path,
      mediaType: file.mediaType,
      name: file.name,
      size: file.bytes.byteLength,
      ...(file.width && file.height ? { width: file.width, height: file.height } : {}),
    };
    await store.put(path, file.bytes, file.mediaType);
    try {
      messages.push(await store.addMessage({ id, threadId, orgId: agent.orgId, userId, passedOn: true, parts: [part, ...(i === 0 ? caption : [])] }));
    } catch (e) {
      await store.remove(path).catch(() => {});
      throw e;
    }
  }
  if (!files.length) messages.push(await store.addMessage({ id: randomUUID(), threadId, orgId: agent.orgId, userId, passedOn: true, parts: caption }));
  await deps.chat.chat.touchThread(threadId);
  return { threadId, messages };
}

/**
 * Stores what a person shares with an agent they may talk to, in its chat, and
 * lets it answer once. Answers when the reply is written (Cloud Run keeps the
 * CPU only while a request is open); the share sheet doesn't wait for that.
 */
export async function shareWithAgent(
  deps: FileDeps,
  userId: string,
  agentId: unknown,
  share: IncomingShare,
  accessToken?: string,
): Promise<{ messages: ChatMessage[]; replied: boolean }> {
  const agent = await talkableAgent(deps, userId, agentId);
  if (!deps.files) throw new Refusal(503, 'files_off', 'files are not configured on this engine');

  const delivery = await readShare(share);
  for (let i = 0; i < Math.max(delivery.files.length, 1); i++) {
    if (!deps.limiter.take(userId)) throw new Refusal(429, 'too_many', 'too many files in the last hour');
  }

  const { threadId, messages } = await deliverToAgent(deps, userId, agent, delivery);
  const { replied } = await replyInThread(deps.chat, userId, threadId, accessToken);
  return { messages, replied };
}
