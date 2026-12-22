// What a run hands over (docs/plans/ongoing/phone-first-replies.md, after
// agent-audio.md): an audio, an image or a PDF an agent made in its run on our
// runner, posted in its chat after its last message. An audio plays with the
// voice notes' player; an image is drawn in the bubble and a PDF opens, as a
// person's file does.
//
// The agent leaves each in ~/outbox/; when Claude Code ends, the runner (root,
// with the run's nonce) uploads each with POST /runs/:id/outbox, then reports.
// An audio is stored where voice notes are («voice-notes», <org>/<chat>/<message>.<ext>),
// a document where a chat's files are («documents», <org>/<chat>/<message>/<name>),
// so each bucket's read policy covers it unchanged. The run keeps each until
// its report (agent_runs.outbox), which posts them as messages of the agent
// (jobs.ts, reportRun); a run that never reports has them removed when the tick
// closes it (expireRuns).
//
// An episode (escuchar.md, decision 5) comes as `<nombre>.episodio.json` beside its audios: at the report, the
// audios it names become the episode in Escuchar (episodes.ts), and the chat gets one line instead of the loose audios.

import { randomUUID } from 'node:crypto';
import type { AudioPart, DocumentPart } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatAgent, ChatDeps } from './chat';
import { Refusal } from './connections';
import { audioLengthMs } from './audioLength';
import { announcement, EpisodeRefusal, type EpisodeFields, type EpisodeStore, matchAudios, readEpisodeFields, audioTitle } from './episodes';
import { FILES_BUCKET, keyName, safeName } from './files';
import type { JobDeps } from './jobs';
import { checkRunner, nonceMatches } from './runner';
import { readAtMost } from './transcribe';
import { BUCKET as VOICE_BUCKET } from './voiceNotes';
import { log } from './log';

/** An episode of about 25 minutes at 128 kbit/s, a long PDF; Cloud Run takes requests up to 32 MiB. */
export const MAX_OUTBOX_BYTES = 25 * 1024 * 1024;
/** La Mesa's two episodes a week, or a report's picture and its PDF, with room. */
export const MAX_OUTBOX_FILES = 4;

type Kind = 'audio' | 'document' | 'episode';

/** An episode's fields, as the runner sends `<nombre>.episodio.json` (runner/src/outbox.ts). */
export const EPISODE_TYPE = 'application/vnd.ghostaff.episode+json';
/** An episode's fields are a few lines of JSON. */
const MAX_EPISODE_BYTES = 64 * 1024;

/** What an outbox may hold: its type, the extensions it goes by, and what it becomes in the chat. */
export const OUTBOX_TYPES: Record<string, { kind: Kind; exts: string[] }> = {
  'audio/mpeg': { kind: 'audio', exts: ['mp3'] },
  'audio/mp4': { kind: 'audio', exts: ['m4a'] },
  'image/png': { kind: 'document', exts: ['png'] },
  'image/jpeg': { kind: 'document', exts: ['jpg', 'jpeg'] },
  'application/pdf': { kind: 'document', exts: ['pdf'] },
  [EPISODE_TYPE]: { kind: 'episode', exts: ['episodio.json'] },
};

/** Where each kind is stored; read when used, since files.ts and voiceNotes.ts are in an import cycle with this file. */
const bucketOf = (kind: 'audio' | 'document'): string => (kind === 'audio' ? VOICE_BUCKET : FILES_BUCKET);

/** One file a run uploaded, waiting for its report: the message that will hold it, named before it exists so the path can carry it. */
export interface OutboxFileItem {
  id: string;
  threadId: string;
  /** `voice-notes` for an audio, `documents` for an image or a PDF. */
  bucket: string;
  part: AudioPart | DocumentPart;
}

/** An episode's fields, waiting for its audios at the report. */
export interface OutboxEpisodeItem {
  id: string;
  threadId: string;
  episode: EpisodeFields;
}

export type OutboxItem = OutboxFileItem | OutboxEpisodeItem;

const isEpisode = (i: OutboxItem): i is OutboxEpisodeItem => 'episode' in i;
const filesOf = (items: OutboxItem[]): OutboxFileItem[] => items.filter((i): i is OutboxFileItem => !isEpisode(i));

/** The buckets, the runs' outbox lists and the agents' messages, with the service role. */
export interface RunOutboxStore {
  put(bucket: string, path: string, bytes: Uint8Array, mediaType: string): Promise<void>;
  remove(bucket: string, paths: string[]): Promise<void>;
  /** The run's files still waiting for its report, in the order uploaded. */
  list(runId: string): Promise<OutboxItem[]>;
  /** Appends one to a run's list. Only the run's own runner calls it, one file after another. */
  add(runId: string, item: OutboxItem): Promise<void>;
  /** Forgets a run's list once posted or removed. */
  clear(runId: string): Promise<void>;
  /** The agent's finished message holding the file, in its chat. */
  post(agent: ChatAgent, item: OutboxFileItem): Promise<void>;
}

/**
 * The file's name as the agent gave it, and its title (the name without its extension, what a person reads above an
 * audio). Null when it has control characters or slashes, no title, a title over 120 characters, or an extension
 * that isn't one of its type's.
 */
export function outboxName(raw: unknown, mediaType: string): { name: string; title: string } | null {
  const type = OUTBOX_TYPES[mediaType];
  if (typeof raw !== 'string' || !type) return null;
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (/[\u0000-\u001f\u007f/\\]/.test(name)) return null;
  const ext = type.exts.find((e) => name.toLowerCase().endsWith(`.${e}`));
  if (!ext) return null;
  const title = name.slice(0, name.length - ext.length - 1).trim();
  if (!title || title.length > 120) return null;
  return { name, title };
}

/** Whether the bytes start as their type does: a file named .pdf that isn't one doesn't get posted. */
export function looksLike(bytes: Uint8Array, mediaType: string): boolean {
  const starts = (...b: number[]) => b.every((x, i) => bytes[i] === x);
  switch (mediaType) {
    case 'audio/mpeg':
      return starts(0x49, 0x44, 0x33) || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0); // an ID3 tag or a frame
    case 'audio/mp4':
      return String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp';
    case 'image/png':
      return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case 'image/jpeg':
      return starts(0xff, 0xd8, 0xff);
    case 'application/pdf':
      return starts(0x25, 0x50, 0x44, 0x46, 0x2d); // %PDF-
    default:
      return false;
  }
}

/** An image's size in pixels, from a PNG's IHDR or a JPEG's first frame header: the bubble lays it out before it loads. */
export function imageSize(bytes: Uint8Array, mediaType: string): { width: number; height: number } | null {
  const u16 = (at: number) => ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
  const u32 = (at: number) => u16(at) * 0x10000 + u16(at + 2);
  let size: { width: number; height: number } | null = null;
  if (mediaType === 'image/png') {
    if (bytes.length >= 24 && String.fromCharCode(...bytes.subarray(12, 16)) === 'IHDR') size = { width: u32(16), height: u32(20) };
  } else if (mediaType === 'image/jpeg') {
    let at = 2;
    while (at + 3 < bytes.length && !size) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1]!;
      if (marker === 0xff) {
        at += 1; // fill
      } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        at += 2; // a marker with no length
      } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        if (at + 8 < bytes.length) size = { height: u16(at + 5), width: u16(at + 7) };
        else return null;
      } else {
        at += 2 + u16(at + 2);
      }
    }
  }
  return size && size.width > 0 && size.height > 0 ? size : null;
}

const bare = (contentType: string | undefined) => (contentType ?? '').split(';')[0]!.trim().toLowerCase();

/**
 * POST /runs/:id/outbox: one file of a run on our runner, which still works and has its spec, proven by our runner's
 * identity and the run's nonce. Stored at once and kept on the run until it reports.
 */
export async function receiveOutboxFile(
  chat: ChatDeps,
  deps: JobDeps,
  caller: string | null,
  runId: string,
  upload: { nonce: string | undefined; name: unknown; contentType: string | undefined; contentLength: string | undefined; body: ReadableStream<Uint8Array> | null },
): Promise<{ id: string }> {
  checkRunner(deps, caller);
  const store = deps.outbox;
  if (!store) throw new Refusal(503, 'outbox_off', 'the run outbox is not configured on this engine');
  const run = /^[0-9a-f-]{36}$/i.test(runId) ? await deps.jobs.run(runId) : null;
  if (!run || !nonceMatches(upload.nonce, run.nonceHash) || run.state !== 'running' || !run.specFetched) throw new Refusal(403, 'not_allowed', 'not this run');
  const mediaType = bare(upload.contentType);
  const type = OUTBOX_TYPES[mediaType];
  if (!type) throw new Refusal(415, 'unsupported_media', 'an agent posts mp3, m4a, png, jpeg or pdf');
  const named = outboxName(upload.name, mediaType);
  if (!named) throw new Refusal(400, 'bad_request', `name must be a title of 1 to 120 characters, without slashes, and .${type.exts.join(' or .')}`);
  if ((await store.list(run.id)).length >= MAX_OUTBOX_FILES) throw new Refusal(429, 'too_many', `at most ${MAX_OUTBOX_FILES} files a run`);
  if (Number(upload.contentLength) > MAX_OUTBOX_BYTES) throw new Refusal(413, 'too_large', `over ${MAX_OUTBOX_BYTES} bytes`);
  const bytes = await readAtMost(upload.body, MAX_OUTBOX_BYTES, () => new Refusal(413, 'too_large', `over ${MAX_OUTBOX_BYTES} bytes`));
  if (bytes.byteLength === 0) throw new Refusal(400, 'bad_request', 'empty file');
  if (type.kind === 'episode') return addEpisode(chat, store, run, bytes);
  if (!looksLike(bytes, mediaType)) throw new Refusal(415, 'unsupported_media', `not a .${type.exts[0]} file`);
  const size = mediaType.startsWith('image/') ? imageSize(bytes, mediaType) : null;
  if (mediaType.startsWith('image/') && !size) throw new Refusal(415, 'unsupported_media', 'an image without its size');

  const agent = await chat.chat.agent(run.agentId);
  if (!agent || agent.orgId !== run.orgId) throw new Refusal(403, 'not_allowed', 'not this run');
  const threadId = run.threadId ?? (await chat.chat.agentChat(agent.id));
  const id = randomUUID();
  const folder = `${run.orgId}/${threadId}`;
  const item: OutboxFileItem =
    type.kind === 'audio'
      ? { id, threadId, bucket: bucketOf('audio'), part: { type: 'audio', path: `${folder}/${id}.${type.exts[0]}`, mediaType, durationMs: audioLengthMs(bytes, mediaType), title: named.title } }
      : {
          id,
          threadId,
          bucket: bucketOf('document'),
          part: { type: 'document', path: `${folder}/${id}/${keyName(named.name)}`, mediaType, name: safeName(named.name), size: bytes.byteLength, ...(size ?? {}) },
        };
  await store.put(item.bucket, item.part.path, bytes, mediaType);
  try {
    await store.add(run.id, item);
  } catch (e) {
    await store.remove(item.bucket, [item.part.path]).catch(() => {});
    throw e;
  }
  return { id };
}

/** An episode's fields, read and checked now, so a mistake is the runner's to report while the agent can still hear it. */
async function addEpisode(chat: ChatDeps, store: RunOutboxStore, run: { id: string; agentId: string; orgId: string; threadId: string | null }, bytes: Uint8Array): Promise<{ id: string }> {
  if (bytes.byteLength > MAX_EPISODE_BYTES) throw new Refusal(413, 'too_large', `an episode's fields are over ${MAX_EPISODE_BYTES} bytes`);
  let episode: EpisodeFields;
  try {
    episode = readEpisodeFields(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (e) {
    throw new Refusal(400, 'bad_episode', e instanceof EpisodeRefusal ? e.message : 'no es JSON');
  }
  const agent = await chat.chat.agent(run.agentId);
  if (!agent || agent.orgId !== run.orgId) throw new Refusal(403, 'not_allowed', 'not this run');
  const threadId = run.threadId ?? (await chat.chat.agentChat(agent.id));
  const id = randomUUID();
  await store.add(run.id, { id, threadId, episode });
  return { id };
}

/** An image is what is seen in the chat, so it goes first; the rest keep the order they were uploaded in (their names'). */
export const inPostingOrder = (items: OutboxFileItem[]): OutboxFileItem[] => {
  const isImage = (i: OutboxFileItem) => i.part.mediaType.startsWith('image/');
  return [...items.filter(isImage), ...items.filter((i) => !isImage(i))];
};

/** At the report: each file the run uploaded, as a message of the agent in its chat, images first. Returns how many. */
export async function postOutbox(deps: JobDeps, agent: ChatAgent, runId: string, waiting?: OutboxItem[]): Promise<number> {
  const store = deps.outbox;
  if (!store) return 0;
  const all = waiting ?? (await store.list(runId));
  const published = await publishEpisodes(deps.episodes, agent, all);
  const items = inPostingOrder(filesOf(all).filter((i) => !published.has(i.id)));
  let posted = 0;
  for (const item of items) {
    try {
      await store.post(agent, item);
      posted++;
    } catch (e) {
      log.error('engine.run.outbox.post.failed', { runId, messageId: item.id, error: e });
      await store.remove(item.bucket, [item.part.path]).catch(() => {});
    }
  }
  if (all.length) await store.clear(runId).catch(() => {});
  return posted;
}

/**
 * Each episode the run left, with the audios it names (by their titles): published, and announced in the chat with
 * one line. Returns the audio items it took, which are not posted loose. An episode whose audios are missing, or that
 * fails to publish, leaves its audios loose in the chat with a line saying why: nothing is lost.
 */
async function publishEpisodes(episodes: EpisodeStore | undefined, agent: ChatAgent, all: OutboxItem[]): Promise<Set<string>> {
  const taken = new Set<string>();
  const wanted = all.filter(isEpisode);
  if (!wanted.length) return taken;
  const audios = filesOf(all).filter((i) => i.part.type === 'audio');
  for (const item of wanted) {
    const f = item.episode;
    const byTitle = new Map(audios.filter((a) => !taken.has(a.id)).map((a) => [audioTitle((a.part as AudioPart).title), a] as const));
    const { audios: matched, missing } = matchAudios(f, new Map([...byTitle].map(([t, a]) => [t, { path: a.part.path, mediaType: a.part.mediaType, durationMs: (a.part as AudioPart).durationMs }])));
    const say = (text: string) => episodes?.announce(agent, item.threadId, text).catch((e) => log.error('engine.episodes.announce.failed', { agentId: agent.id, error: e }));
    if (!episodes) {
      log.error('engine.episodes.off', { agentId: agent.id });
      continue;
    }
    if (missing.length) {
      await say(`No he podido publicar «${f.title}» en Escuchar: faltan ${missing.map((t) => `«${t}»`).join(', ')} en ~/outbox/. Dejo aquí los audios que sí han llegado.`);
      continue;
    }
    try {
      const { created } = await episodes.publish(agent, f, matched);
      for (const a of f.audios) taken.add(byTitle.get(a.title)!.id);
      await say(announcement(f, created));
    } catch (e) {
      log.error('engine.episodes.publish.failed', { agentId: agent.id, error: e });
      await say(`No he podido publicar «${f.title}» en Escuchar ahora; dejo aquí sus audios.`);
    }
  }
  return taken;
}

/** A run closed without its report: what it uploaded goes, since nobody said it was ready. */
export async function dropOutbox(deps: JobDeps, runId: string): Promise<void> {
  const store = deps.outbox;
  if (!store) return;
  const listed = await store.list(runId);
  if (!listed.length) return;
  const items = filesOf(listed);
  for (const bucket of new Set(items.map((i) => i.bucket))) {
    await store.remove(
      bucket,
      items.filter((i) => i.bucket === bucket).map((i) => i.part.path),
    );
  }
  await store.clear(runId);
}

const isOutboxItem = (x: unknown): x is OutboxItem => {
  const i = x as Partial<OutboxFileItem & OutboxEpisodeItem> | null;
  if (!i || typeof i.id !== 'string' || typeof i.threadId !== 'string') return false;
  if (i.episode !== undefined) return typeof i.episode === 'object' && i.episode !== null && typeof i.episode.title === 'string' && Array.isArray(i.episode.audios);
  return (i.bucket === bucketOf('audio') || i.bucket === bucketOf('document')) && !!i.part && typeof i.part.path === 'string';
};

/** `afterAgentWrite` runs after each post, as in `supabaseChatStore`: the pushes go out. */
export function supabaseRunOutboxStore(admin: SupabaseClient, opts: { afterAgentWrite?: () => void } = {}): RunOutboxStore {
  const list = async (runId: string): Promise<OutboxItem[]> => {
    const { data, error } = await admin.from('agent_runs').select('outbox').eq('id', runId).maybeSingle();
    if (error) throw error;
    const items = (data as { outbox?: unknown } | null)?.outbox;
    return Array.isArray(items) ? items.filter(isOutboxItem) : [];
  };
  return {
    async put(bucket, path, bytes, mediaType) {
      const { error } = await admin.storage.from(bucket).upload(path, bytes, { contentType: mediaType, upsert: false });
      if (error) throw error;
    },
    async remove(bucket, paths) {
      const { error } = await admin.storage.from(bucket).remove(paths);
      if (error) throw error;
    },
    list,
    async add(runId, item) {
      // Read and write: the run's runner is its only writer, and it uploads one file after another.
      const { error } = await admin
        .from('agent_runs')
        .update({ outbox: [...(await list(runId)), item] })
        .eq('id', runId)
        .eq('state', 'running');
      if (error) throw error;
    },
    async clear(runId) {
      const { error } = await admin.from('agent_runs').update({ outbox: [] }).eq('id', runId);
      if (error) throw error;
    },
    async post(agent, item) {
      const now = new Date().toISOString();
      const { error } = await admin.from('messages').insert({
        id: item.id,
        thread_id: item.threadId,
        org_id: agent.orgId,
        author_kind: 'agent',
        author_agent: agent.id,
        author_name: agent.name,
        parts: [item.part],
        state: 'done',
        finished_at: now,
      });
      if (error) throw error;
      const { error: touched } = await admin.from('threads').update({ last_message_at: now }).eq('id', item.threadId);
      if (touched) log.error('engine.chat.thread.touch.failed', { threadId: item.threadId, error: touched });
      opts.afterAgentWrite?.();
    },
  };
}
