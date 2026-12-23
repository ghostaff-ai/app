// The fakes for Ghostaff's WhatsApp and Instagram tests (whatsapp-instagram-channels.md): a chat, its files and
// voice notes, the channels' store and Meta's side, behind the engine's real routes.

import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ChatMessage, VoicePart } from '@ghostaff/shared';
import { createApp } from '../../src/app';
import type { ChatAgent, ChatStore, ChatThreadHead, Level, ModelTurn, Writer } from '../../src/chat';
import { Refusal } from '../../src/connections';
import type { FileStore } from '../../src/files';
import type { ChannelApi, ChannelSpace, ChannelStore, ReplyRequest } from '../../src/channels/inbox';
import { NoteLimiter } from '../../src/transcribe';
import { NO_TOOLS } from '../../src/tools';
import { MemoryVault } from '../../src/vault';
import type { VoiceNoteStore } from '../../src/voiceNotes';

export const fixture = (name: string, channel: 'whatsapp' | 'instagram' = 'whatsapp'): unknown =>
  JSON.parse(readFileSync(new URL(`./${channel}/${name}.json`, import.meta.url), 'utf8'));

export const SECRET = 'meta-app-secret-for-tests';
export const VERIFY = 'verify-token-for-tests';
export const NUMBER_ID = '106540352242922';
export const IG_ACCOUNT = '17841400000000001';
export const PHONE = '+34600111222';
export const ANA = '00000000-0000-0000-0000-00000000000a';
export const BEA = '00000000-0000-0000-0000-00000000000b';
export const PERSONAL = '10000000-0000-0000-0000-000000000001';
export const ACME = '10000000-0000-0000-0000-000000000002';
export const DIRECCION = '20000000-0000-0000-0000-000000000001';
export const ACME_DIRECCION = '20000000-0000-0000-0000-000000000002';
export const CHAT = '30000000-0000-0000-0000-000000000001';
export const ACME_CHAT = '30000000-0000-0000-0000-000000000002';
export const agents: Record<string, ChatAgent> = {
  [DIRECCION]: { id: DIRECCION, orgId: PERSONAL, name: 'Dirección', ghost: 'secretaria', department: 'direccion' },
  [ACME_DIRECCION]: { id: ACME_DIRECCION, orgId: ACME, name: 'Dirección', ghost: 'secretaria', department: 'direccion' },
};
export const chatOf: Record<string, string> = { [DIRECCION]: CHAT, [ACME_DIRECCION]: ACME_CHAT };

export const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;

/** A text message from `from` as Meta sends it. */
export function textBody(text: string, id = `wamid.${Math.random()}`, from = PHONE.slice(1)) {
  const body = structuredClone(fixture('forwarded-text')) as { entry: { changes: { value: { messages: Record<string, unknown>[] } }[] }[] };
  Object.assign(body.entry[0]!.changes[0]!.value.messages[0]!, { id, from, text: { body: text } });
  return body;
}

export interface Setup {
  levels?: Record<string, Level>;
  spaces?: ChannelSpace[];
  links?: Map<string, { userId: string; spaceId: string | null }>;
  media?: Record<string, { bytes: Uint8Array; mediaType: string } | Error>;
  transcript?: string | Error;
  /** spacesOf throws after this many calls. */
  spacesFailAfter?: number;
  kickFails?: boolean;
  /** The agent's writer waits for it before answering. */
  gate?: Promise<void>;
}

export function setup(o: Setup = {}) {
  const levels = o.levels ?? { [ANA]: 'talk' };
  const spaces = o.spaces ?? [
    { orgId: ACME, name: 'Acme', personal: false, mainAgentId: ACME_DIRECCION },
    { orgId: PERSONAL, name: 'Personal', personal: true, mainAgentId: DIRECCION },
  ];
  const messages: ChatMessage[] = [];
  const passedOn: boolean[] = [];
  const files = new Map<string, Uint8Array>();
  const audio = new Map<string, Uint8Array>();
  const asked: ModelTurn[][] = [];
  const sentTexts: { to: string; text: string }[] = [];
  const read: string[] = [];
  const kicked: ReplyRequest[] = [];
  const downloads: string[] = [];
  const seen = new Set<string>();
  const codes = new Map<string, string>([['K7M2QX', ANA]]);
  const links = o.links ?? new Map<string, { userId: string; spaceId: string | null }>();
  const at = () => new Date(Date.UTC(2026, 11, 1, 10, 0, messages.length)).toISOString();
  const person = (m: { id: string; threadId: string; userId: string; parts: ChatMessage['parts'] }): ChatMessage => ({
    id: m.id,
    threadId: m.threadId,
    authorKind: 'person',
    authorUserId: m.userId,
    authorAgentId: null,
    authorName: 'Ana',
    parts: m.parts,
    state: 'done',
    steps: [],
    createdAt: at(),
  });
  const fileStore: FileStore = {
    put: async (path, bytes) => void files.set(path, bytes),
    get: async (path) => files.get(path) ?? Promise.reject(new Error('missing')),
    remove: async (path) => void files.delete(path),
    addMessage: async (m) => {
      const msg = person(m);
      messages.push(msg);
      passedOn.push(m.passedOn);
      return msg;
    },
    quotePart: async () => null,
    message: async (id) => messages.find((m) => m.id === id) ?? null,
  };
  const voice: VoiceNoteStore = {
    putAudio: async (path, bytes) => void audio.set(path, bytes),
    getAudio: async (path) => audio.get(path) ?? Promise.reject(new Error('missing')),
    removeAudio: async (path) => void audio.delete(path),
    addVoiceNote: async (n) => {
      const msg = person({ ...n, parts: [n.part] });
      messages.push(msg);
      passedOn.push(n.passedOn);
      return msg;
    },
    quotePart: async () => null,
    deleteMessageOf: async () => null,
    message: async (id) => messages.find((m) => m.id === id) ?? null,
    leftBehind: async () => [],
    setParts: async (id, parts) => {
      const m = messages.find((x) => x.id === id);
      if (m) m.parts = parts;
    },
  };
  let working: string | null = null;
  const chat = {
    levelFor: async (_a: string, u: string) => levels[u] ?? 'none',
    threadLevelFor: async (_t: string, u: string) => levels[u] ?? 'none',
    thread: async (id: string) => {
      const agentId = Object.keys(chatOf).find((a) => chatOf[a] === id);
      return agentId ? { id, orgId: agents[agentId]!.orgId, agentId, title: 'Dirección' } : null;
    },
    agent: async (id: string) => agents[id] ?? null,
    orgAgents: async (org: string) => Object.values(agents).filter((a) => a.orgId === org),
    org: async () => ({ name: 'Personal', kind: 'personal' as const, previewConnectors: [] }),
    memberNames: async () => ['Ana'],
    recentMessages: async (t: string) => messages.filter((m) => m.threadId === t),
    conversation: async (t: string) => ({ summary: null, messages: messages.filter((m) => m.threadId === t) }),
    saveSummary: async () => true,
    searchMessages: async () => [],
    startReply: async (thread: ChatThreadHead, _a: ChatAgent, _s: string[], r?: { replyTo?: string }) => {
      if (working) return null;
      working = `reply-${messages.length}`;
      messages.push({ id: working, threadId: thread.id, authorKind: 'agent', authorUserId: null, authorAgentId: thread.agentId, authorName: 'Dirección', parts: [], state: 'working', steps: [], replyTo: r?.replyTo ?? null, createdAt: at() });
      return working;
    },
    updateReply: async (id: string, patch: { state?: ChatMessage['state']; text?: string }) => {
      const reply = messages.find((m) => m.id === id);
      if (!reply) return;
      if (patch.text !== undefined) reply.parts = [{ type: 'text', text: patch.text }];
      if (patch.state) reply.state = patch.state;
      if (patch.state && patch.state !== 'working') working = null;
    },
    deleteMessage: async () => {},
    touchThread: async () => {},
    agentChat: async (agentId: string) => chatOf[agentId]!,
    aiAccounts: async () => [{ id: 'key-1', provider: 'anthropic' as const }],
    recordAiUse: async () => {},
    proposeAction: async () => 'action-1',
  } as unknown as ChatStore;
  const write: Writer = async (req) => {
    asked.push(req.messages);
    await o.gate;
    req.onText('Guardado.');
  };
  let spacesCalls = 0;
  const transcribe = async () => {
    if (o.transcript instanceof Error) throw o.transcript;
    return o.transcript ?? 'Recuérdame llamar al gestor';
  };
  const store: ChannelStore = {
    firstSight: async (channel, id) => {
      const key = `${channel}:${id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    forget: async (channel, id) => void seen.delete(`${channel}:${id}`),
    link: async (code, channel, externalId) => {
      const userId = codes.get(code.toUpperCase());
      if (!userId) return null;
      void channel;
      codes.delete(code.toUpperCase());
      links.set(externalId, { userId, spaceId: null });
      return userId;
    },
    linkOf: async (_c, externalId) => links.get(externalId) ?? null,
    spacesOf: async () => {
      if (o.spacesFailAfter !== undefined && spacesCalls++ >= o.spacesFailAfter) throw new Error('database down');
      return spaces;
    },
  };
  const api: ChannelApi = {
    download: async (ref, max) => {
      downloads.push(ref);
      const m = o.media?.[ref];
      if (!m) throw new Error('unknown media');
      if (m instanceof Error) throw m;
      if (m.bytes.byteLength > max) throw new Refusal(413, 'too_large', 'too large');
      return m;
    },
    sendText: async (to, text) => void sentTexts.push({ to, text }),
    markRead: async (id) => void read.push(id),
  };
  const app = createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
    chat: { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS, fileOf: (p) => fileStore.get(p) },
    accounts: {} as never,
    actions: {} as never,
    files: fileStore,
    voice,
    transcriber: { transcribe },
    channels: {
      whatsapp: { appSecret: SECRET, verifyToken: VERIFY, phoneNumberId: NUMBER_ID, number: '+15551234567', api },
      instagram: { appSecret: SECRET, verifyToken: VERIFY, accountId: IG_ACCOUNT, username: 'ghostaff.ai', api },
      store,
      kick: async (req) => {
        kicked.push(req);
        if (o.kickFails) throw new Error('channel reply answered 503');
      },
      self: { callerFromToken: async (t) => (t === 'engine-id-token' ? 'engine@ghostaff-beta.iam.gserviceaccount.com' : t === 'other-id-token' ? 'someone@else.com' : null), audience: 'https://engine.test', account: 'engine@ghostaff-beta.iam.gserviceaccount.com' },
      quietMs: 0,
    },
  });
  const post = (body: unknown, signature?: string, channel: 'whatsapp' | 'instagram' = 'whatsapp') => {
    const raw = JSON.stringify(body);
    return app.request(`/webhooks/${channel}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature ?? sign(raw) }, body: raw });
  };
  const replyFor = (req: ReplyRequest, token = 'engine-id-token') =>
    app.request('/internal/channel-reply', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
  const batchDeps = { files: { chat: { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS }, files: fileStore, limiter: new NoteLimiter({ max: 60 }) }, voice: { chat: { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS }, voice, transcriber: { transcribe }, limiter: new NoteLimiter() } };
  return { app, post, replyFor, messages, passedOn, files, audio, asked, sentTexts, read, kicked, downloads, links, batchDeps };
}

/** Just after the fake chat's messages: a note written there is still being transcribed. */
export const SOON = { now: () => Date.parse('2026-12-01T10:01:00Z') };
export const anaLinked = () => new Map([[PHONE, { userId: ANA, spaceId: null }]]);
export const docOf = (m: ChatMessage) => m.parts.find((p) => p.type === 'document') as unknown as { path: string; name: string; mediaType: string; size: number };
export const voiceOf = (m: ChatMessage) => m.parts.find((p) => p.type === 'voice') as unknown as VoicePart;

