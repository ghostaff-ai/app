// What a person sends to Ghostaff's WhatsApp or its Instagram lands in their main agent's chat
// (docs/plans/ongoing/whatsapp-instagram-channels.md), as a share from the iPhone does (shares.ts): text
// as a message, a photo or a document as a file, an audio as a voice note. Ghostaff knows the person by
// who sends: a sender is linked once, with a code from the app («vincular K7M2QX»). A stranger gets one
// answer and nothing they sent is kept.
//
// The webhook stores and answers Meta at once (Meta retries a slow one); the agent's answer runs in a
// request of its own (`answerBatch`, through POST /internal/channel-reply), one per message, and only
// one of them answers a batch: forwarding five photos sends five webhooks. Nothing here logs a body, a
// phone number or a file.

import { type ChatMessage, isVoicePart, MAIN_AGENT_NAME } from '@ghostaff/shared';
import { type Channel, linkCodeIn } from '@ghostaff/shared/services';
import { type ChatAgent, replyInThread } from '../chat';
import { Refusal } from '../connections';
import { ACCEPTED, type FileDeps, MAX_FILE_BYTES, safeName } from '../files';
import { log } from '../log';
import { deliverToAgent } from '../shares';
import { audioType, MAX_AUDIO_BYTES, type NoteLimiter } from '../transcribe';
import { keepNote, transcribeMessage, type VoiceNoteDeps } from '../voiceNotes';

/** What a message brings, the same for every channel. */
export type InboundContent =
  | { kind: 'text'; text: string }
  /** A file to fetch from the platform by `ref`; an audio (`voice`) becomes a voice note. */
  /** `mediaType` is empty when only the download can tell (an Instagram file). */
  | { kind: 'media'; ref: string; mediaType: string; name: string; caption: string; voice: boolean }
  | { kind: 'unsupported' };

export interface Inbound {
  channel: Channel;
  /** The platform's message id: a message Meta sends twice is handled once. */
  id: string;
  /** The sender: a phone in E.164, or an Instagram-scoped id. */
  from: string;
  content: InboundContent;
}

/** What the engine asks of a platform. */
export interface ChannelApi {
  /** A file's bytes, at most `max` (a 413 Refusal beyond). */
  download(ref: string, max: number): Promise<{ bytes: Uint8Array; mediaType: string }>;
  sendText(to: string, text: string): Promise<void>;
  /** The blue ticks, or Instagram's «visto»: Ghostaff has it. */
  markRead(messageId: string, from: string): Promise<void>;
}

/** A space the person belongs to, with its main agent. */
export interface ChannelSpace {
  orgId: string;
  name: string;
  /** Their own personal space. */
  personal: boolean;
  mainAgentId: string | null;
}

/** The links and the messages already handled, with the service role. */
export interface ChannelStore {
  /** True the first time a message id is seen; false for a repeat. */
  firstSight(channel: Channel, messageId: string): Promise<boolean>;
  /** Forgets a message id, so Meta's retry of a message that failed is handled again. */
  forget(channel: Channel, messageId: string): Promise<void>;
  /** Spends a live code from `externalId` and links it to the code's owner (link_channel); the owner, or null. */
  link(code: string, channel: Channel, externalId: string): Promise<string | null>;
  linkOf(channel: Channel, externalId: string): Promise<{ userId: string; spaceId: string | null } | null>;
  spacesOf(userId: string): Promise<ChannelSpace[]>;
}

export interface InboxDeps {
  files: FileDeps;
  voice: VoiceNoteDeps;
  store: ChannelStore;
  api(channel: Channel): ChannelApi | null;
  /** One answer an hour to a sender who isn't linked. */
  strangers: NoteLimiter;
  /** Five codes an hour from one sender, per instance: with 32⁶ codes alive 15 minutes, a guard against a loop more than a guesser. */
  codes: NoteLimiter;
}

/** The answer to a batch: started for the message just stored. */
export interface ReplyRequest {
  userId: string;
  threadId: string;
  messageId: string;
}

const CONNECT = { whatsapp: 'Conectar WhatsApp', instagram: 'Conectar Instagram' } as const;

export const REPLIES = {
  stranger: (c: Channel) => `Hola, soy Ghostaff. Para que lo que me mandes llegue a tu espacio, abre la app, ve a Perfil (o Empresa) y toca ${CONNECT[c]}.`,
  linked: (space: string | null) =>
    space ? `Listo. Lo que me reenvíes aquí llegará a ${MAIN_AGENT_NAME}, en tu espacio ${space}.` : `Listo, ya está conectado. Lo que me reenvíes aquí llegará a ${MAIN_AGENT_NAME}.`,
  badCode: (c: Channel) => `Ese código ya no sirve. Pide uno nuevo en la app, en Perfil (o Empresa): ${CONNECT[c]}.`,
  tooManyCodes: 'Demasiados intentos con códigos. Prueba otra vez dentro de una hora.',
  noSpace: `No encuentro a ${MAIN_AGENT_NAME} en ninguno de tus espacios. Abre la app para crear el tuyo.`,
  notSaved: (why: string) => `Esto no lo he podido guardar: ${why}.`,
};

const MB = 1024 * 1024;

/** Where a linked person's messages go: the space they chose, else their personal space, else the first they may talk in. */
export async function targetFor(deps: InboxDeps, userId: string, spaceId: string | null): Promise<{ agent: ChatAgent; space: string } | null> {
  const spaces = await deps.store.spacesOf(userId);
  const rank = (s: ChannelSpace) => (s.orgId === spaceId ? 0 : s.personal ? 1 : 2);
  const ordered = [...spaces].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'es'));
  const chat = deps.files.chat.chat;
  for (const s of ordered) {
    if (!s.mainAgentId) continue;
    const agent = await chat.agent(s.mainAgentId);
    if (agent && (await chat.levelFor(agent.id, userId)) === 'talk') return { agent, space: s.name };
  }
  return null;
}

/** Sends a short answer in the channel; a failure is logged, never thrown: what was stored stays stored. */
async function answer(api: ChannelApi, inbound: Inbound, text: string, what: string): Promise<void> {
  await api.sendText(inbound.from, text).catch((e) => log.error('engine.channels.answer.failed', { channel: inbound.channel, what, error: e }));
}

/**
 * Handles one message from a channel. Returns the reply to start when it was stored in a chat, else
 * null. A failure that Meta's retry could mend (the platform or the database) is thrown, after
 * forgetting the message so the retry is handled.
 */
export async function receive(deps: InboxDeps, inbound: Inbound): Promise<ReplyRequest | null> {
  const api = deps.api(inbound.channel);
  if (!api) throw new Error(`channel ${inbound.channel} is not configured`);
  if (!(await deps.store.firstSight(inbound.channel, inbound.id))) return null;
  try {
    return await handle(deps, api, inbound);
  } catch (e) {
    await deps.store.forget(inbound.channel, inbound.id);
    throw e;
  }
}

async function handle(deps: InboxDeps, api: ChannelApi, inbound: Inbound): Promise<ReplyRequest | null> {
  const { channel, from, content } = inbound;
  const code = content.kind === 'text' ? linkCodeIn(content.text) : null;
  if (code) {
    if (!deps.codes.take(from)) {
      await answer(api, inbound, REPLIES.tooManyCodes, 'too_many_codes');
      return null;
    }
    const userId = await deps.store.link(code, channel, from);
    if (!userId) {
      await answer(api, inbound, REPLIES.badCode(channel), 'bad_code');
      return null;
    }
    log.info('engine.channels.link.linked', { channel });
    // The code is spent: from here a failure must not reach Meta's retry, which would call it unknown.
    const target = await targetFor(deps, userId, null).catch((e) => {
      log.error('engine.channels.link.target.failed', { channel, error: e });
      return null;
    });
    await answer(api, inbound, REPLIES.linked(target?.space ?? null), 'linked');
    return null;
  }

  const link = await deps.store.linkOf(channel, from);
  if (!link) {
    if (deps.strangers.take(from)) await answer(api, inbound, REPLIES.stranger(channel), 'stranger');
    return null;
  }
  const target = await targetFor(deps, link.userId, link.spaceId);
  if (!target) {
    await answer(api, inbound, REPLIES.noSpace, 'no_space');
    return null;
  }

  const stored = await store(deps, api, inbound, link.userId, target.agent);
  if (typeof stored === 'string') {
    await answer(api, inbound, REPLIES.notSaved(stored), 'not_saved');
    return null;
  }
  await api.markRead(inbound.id, from).catch((e) => log.warn('engine.channels.read.failed', { channel, error: e }));
  return { userId: link.userId, ...stored };
}

/** Writes the message into the agent's chat; a string says, in the person's words, why it wasn't. */
async function store(
  deps: InboxDeps,
  api: ChannelApi,
  { content }: Inbound,
  userId: string,
  agent: ChatAgent,
): Promise<{ threadId: string; messageId: string } | string> {
  if (content.kind === 'unsupported') return 'este tipo de mensaje todavía no lo guardo';
  if (content.kind === 'text') {
    if (!deps.files.limiter.take(userId)) return 'has mandado demasiado en la última hora, prueba más tarde';
    const { threadId, messages } = await deliverToAgent(deps.files, userId, agent, { text: content.text, files: [] });
    return { threadId, messageId: messages[0]!.id };
  }

  if (content.voice) {
    const { voice, transcriber } = deps.voice;
    if (!voice || !transcriber) return 'las notas de voz no están activas';
    if (!deps.voice.limiter.take(userId)) return 'has mandado demasiadas notas de voz en la última hora, prueba más tarde';
    const got = await fetchMedia(api, content.ref, MAX_AUDIO_BYTES);
    if (typeof got === 'string') return got;
    let mimeType: string;
    try {
      mimeType = audioType(got.mediaType || content.mediaType);
    } catch {
      return 'este audio no lo sé leer';
    }
    const threadId = await deps.files.chat.chat.agentChat(agent.id);
    const message = await keepNote(voice, { userId, orgId: agent.orgId, threadId, audio: got.bytes, mimeType, durationMs: null, passedOn: true });
    await deps.files.chat.chat.touchThread(threadId);
    return { threadId, messageId: message.id };
  }

  const notAccepted = 'este tipo de archivo todavía no lo guardo';
  if (content.mediaType && !ACCEPTED.test(content.mediaType)) return notAccepted;
  if (!deps.files.limiter.take(userId)) return 'has mandado demasiado en la última hora, prueba más tarde';
  const got = await fetchMedia(api, content.ref, MAX_FILE_BYTES);
  if (typeof got === 'string') return got;
  const mediaType = ACCEPTED.test(got.mediaType) ? got.mediaType : content.mediaType;
  if (!ACCEPTED.test(mediaType)) return notAccepted;
  const { threadId, messages } = await deliverToAgent(deps.files, userId, agent, {
    text: content.caption,
    files: [{ bytes: got.bytes, mediaType, name: safeName(content.name) }],
  });
  return { threadId, messageId: messages[0]!.id };
}

/** The file, or why the person can't send it; a failure of the platform is thrown for Meta to retry. */
async function fetchMedia(api: ChannelApi, ref: string, max: number): Promise<{ bytes: Uint8Array; mediaType: string } | string> {
  try {
    return await api.download(ref, max);
  } catch (e) {
    if (e instanceof Refusal && e.status === 413) return `pesa más de ${Math.round(max / MB)} MB`;
    throw e;
  }
}

/** The person's own messages in a chat, oldest first. */
const theirs = (messages: ChatMessage[], userId: string) => messages.filter((m) => m.authorKind === 'person' && m.authorUserId === userId && !m.deletedAt);
/**
 * A voice note still being transcribed by its own request. One left «pending» longer than a
 * transcription can take (its request died, or the app was closed before asking) is stuck, and
 * holds nothing: else it would silence every batch after it.
 */
const STUCK_AFTER_MS = 5 * 60_000;
const beingTranscribed = (m: ChatMessage, now: number) =>
  m.parts.some((p) => isVoicePart(p) && p.transcription === 'pending') && now - Date.parse(m.createdAt) < STUCK_AFTER_MS;

/**
 * The agent's answer to what came in, from one message's request. Each request transcribes its own
 * voice note, waits until `quietMs` after it started, and then answers unless another will: while a
 * voice note of the person's is still being transcribed (its own request answers once done), or, for
 * a message that isn't a voice note, while a newer one of theirs has arrived (the newest answers).
 * Two requests answering at once write one reply: the chat answers what waits once (chat.ts).
 */
export async function answerBatch(
  deps: { files: FileDeps; voice: VoiceNoteDeps },
  req: ReplyRequest,
  { quietMs = 5_000, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now = Date.now }: { quietMs?: number; sleep?: (ms: number) => Promise<void>; now?: () => number } = {},
): Promise<{ replied: boolean }> {
  const started = now();
  const chat = deps.files.chat.chat;
  const recent = () => chat.recentMessages(req.threadId, 40);
  const own = (await recent()).find((m) => m.id === req.messageId);
  if (!own) return { replied: false };
  const isVoice = own.parts.some(isVoicePart);
  if (isVoice) {
    await transcribeMessage(deps.voice, own).catch((e) => log.warn('engine.channels.transcribe.failed', { error: e }));
  }
  const left = started + quietMs - now();
  if (left > 0) await sleep(left);

  const mine = theirs(await recent(), req.userId);
  if (mine.some((m) => m.id !== req.messageId && beingTranscribed(m, now()))) return { replied: false };
  if (!isVoice) {
    const at = mine.findIndex((m) => m.id === req.messageId);
    if (at >= 0 && at < mine.length - 1) return { replied: false };
  }
  return replyInThread(deps.files.chat, req.userId, req.threadId);
}

/**
 * Starts a batch's answer as a request from the engine to itself, with its own Google identity, so
 * Cloud Run keeps a CPU for it after the webhook has answered Meta. Resolves once that request is
 * under way: POST /internal/channel-reply answers its headers at once and stays open until the agent
 * has written; its body is read to the end, never cut, so the request isn't either.
 */
export function selfCall(o: { url: string; idToken: () => Promise<string>; fetch?: typeof fetch }): (req: ReplyRequest) => Promise<void> {
  const f = o.fetch ?? fetch;
  return async (req) => {
    const res = await f(`${o.url}/internal/channel-reply`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await o.idToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`channel reply answered ${res.status}`);
    }
    void res.text().catch((e) => log.warn('engine.channels.reply.cut', { error: e }));
  };
}
