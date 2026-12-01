import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ChatMessage, VoicePart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { ChatAgent, ChatStore, ChatThreadHead, Level, ModelTurn, Writer } from '../src/chat';
import { Refusal } from '../src/connections';
import type { FileStore } from '../src/files';
import { answerBatch, type ChannelApi, type ChannelSpace, type ChannelStore, REPLIES, type ReplyRequest, selfCall } from '../src/channels/inbox';
import { parseWebhook, signedByMeta, verifyChallenge, whatsappApi } from '../src/channels/whatsapp';
import { NoteLimiter } from '../src/transcribe';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';
import type { VoiceNoteStore } from '../src/voiceNotes';

// Ghostaff's WhatsApp number (whatsapp-instagram-channels.md), with Meta's webhook bodies as Meta sends them.

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/whatsapp/${name}.json`, import.meta.url), 'utf8'));

const SECRET = 'meta-app-secret-for-tests';
const VERIFY = 'verify-token-for-tests';
const NUMBER_ID = '106540352242922';
const PHONE = '+34600111222';
const ANA = '00000000-0000-0000-0000-00000000000a';
const BEA = '00000000-0000-0000-0000-00000000000b';
const PERSONAL = '10000000-0000-0000-0000-000000000001';
const ACME = '10000000-0000-0000-0000-000000000002';
const DIRECCION = '20000000-0000-0000-0000-000000000001';
const ACME_DIRECCION = '20000000-0000-0000-0000-000000000002';
const CHAT = '30000000-0000-0000-0000-000000000001';
const ACME_CHAT = '30000000-0000-0000-0000-000000000002';
const agents: Record<string, ChatAgent> = {
  [DIRECCION]: { id: DIRECCION, orgId: PERSONAL, name: 'Dirección', ghost: 'secretaria', department: 'direccion' },
  [ACME_DIRECCION]: { id: ACME_DIRECCION, orgId: ACME, name: 'Dirección', ghost: 'secretaria', department: 'direccion' },
};
const chatOf: Record<string, string> = { [DIRECCION]: CHAT, [ACME_DIRECCION]: ACME_CHAT };

const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;

/** A text message from `from` as Meta sends it. */
function textBody(text: string, id = `wamid.${Math.random()}`, from = PHONE.slice(1)) {
  const body = structuredClone(fixture('forwarded-text')) as { entry: { changes: { value: { messages: Record<string, unknown>[] } }[] }[] };
  Object.assign(body.entry[0]!.changes[0]!.value.messages[0]!, { id, from, text: { body: text } });
  return body;
}

interface Setup {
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

function setup(o: Setup = {}) {
  const levels = o.levels ?? { [ANA]: 'talk' };
  const spaces = o.spaces ?? [
    { orgId: ACME, name: 'Acme', personal: false, mainAgentId: ACME_DIRECCION },
    { orgId: PERSONAL, name: 'Personal', personal: true, mainAgentId: DIRECCION },
  ];
  const messages: ChatMessage[] = [];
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
      return msg;
    },
    quotePart: async () => null,
  };
  const voice: VoiceNoteStore = {
    putAudio: async (path, bytes) => void audio.set(path, bytes),
    getAudio: async (path) => audio.get(path) ?? Promise.reject(new Error('missing')),
    removeAudio: async (path) => void audio.delete(path),
    addVoiceNote: async (n) => {
      const msg = person({ ...n, parts: [n.part] });
      messages.push(msg);
      return msg;
    },
    quotePart: async () => null,
    deleteMessageOf: async () => null,
    message: async (id) => messages.find((m) => m.id === id) ?? null,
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
    org: async () => ({ name: 'Personal', kind: 'personal' as const }),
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
      if (!userId || channel !== 'whatsapp') return null;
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
    chat: { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS, photoOf: (p) => fileStore.get(p) },
    accounts: {} as never,
    actions: {} as never,
    files: fileStore,
    voice,
    transcriber: { transcribe },
    channels: {
      whatsapp: { appSecret: SECRET, verifyToken: VERIFY, phoneNumberId: NUMBER_ID, number: '+15551234567', api },
      store,
      kick: async (req) => {
        kicked.push(req);
        if (o.kickFails) throw new Error('channel reply answered 503');
      },
      self: { callerFromToken: async (t) => (t === 'engine-id-token' ? 'engine@ghostaff-beta.iam.gserviceaccount.com' : t === 'other-id-token' ? 'someone@else.com' : null), audience: 'https://engine.test', account: 'engine@ghostaff-beta.iam.gserviceaccount.com' },
      quietMs: 0,
    },
  });
  const post = (body: unknown, signature?: string) => {
    const raw = JSON.stringify(body);
    return app.request('/webhooks/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature ?? sign(raw) }, body: raw });
  };
  const replyFor = (req: ReplyRequest, token = 'engine-id-token') =>
    app.request('/internal/channel-reply', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
  const batchDeps = { files: { chat: { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS }, files: fileStore, limiter: new NoteLimiter({ max: 60 }) }, voice: { chat: { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS }, voice, transcriber: { transcribe }, limiter: new NoteLimiter() } };
  return { app, post, replyFor, messages, files, audio, asked, sentTexts, read, kicked, downloads, links, batchDeps };
}

/** Just after the fake chat's messages: a note written there is still being transcribed. */
const SOON = { now: () => Date.parse('2026-12-01T10:01:00Z') };
const anaLinked = () => new Map([[PHONE, { userId: ANA, spaceId: null }]]);
const docOf = (m: ChatMessage) => m.parts.find((p) => p.type === 'document') as unknown as { path: string; name: string; mediaType: string; size: number };
const voiceOf = (m: ChatMessage) => m.parts.find((p) => p.type === 'voice') as unknown as VoicePart;

describe('the webhook handshake and signature', () => {
  it('answers Meta\'s challenge only with our verify token', async () => {
    const { app } = setup();
    const ok = await app.request(`/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1158201444`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('1158201444');
    expect((await app.request('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1158201444')).status).toBe(403);
    expect((await app.request(`/webhooks/whatsapp?hub.mode=unsubscribe&hub.verify_token=${VERIFY}&hub.challenge=1`)).status).toBe(403);
  });

  it('checks the signature against the raw body', () => {
    const raw = new TextEncoder().encode('{"a":1}');
    const good = `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
    expect(signedByMeta(SECRET, raw, good)).toBe(true);
    expect(signedByMeta(SECRET, raw, good.toUpperCase().replace('SHA256=', 'sha256='))).toBe(true);
    expect(signedByMeta(SECRET, new TextEncoder().encode('{"a":2}'), good)).toBe(false);
    expect(signedByMeta('other-secret', raw, good)).toBe(false);
    expect(signedByMeta(SECRET, raw, undefined)).toBe(false);
    expect(signedByMeta(SECRET, raw, 'sha1=abc')).toBe(false);
  });

  it('refuses a body that isn\'t signed with the app\'s secret, and keeps nothing', async () => {
    const { post, messages, sentTexts, links } = setup({ links: anaLinked() });
    expect((await post(textBody('hola'), 'sha256=' + '0'.repeat(64))).status).toBe(401);
    expect((await post(textBody('hola'), '')).status).toBe(401);
    expect(messages).toHaveLength(0);
    expect(sentTexts).toHaveLength(0);
    expect(links.size).toBe(1);
  });

  it('is off without a configured number', async () => {
    const app = createApp({ store: {} as never, vault: new MemoryVault(), checks: {} as never, userFromToken: async () => null, chat: {} as never, accounts: {} as never, actions: {} as never });
    expect((await app.request('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1')).status).toBe(404);
    expect((await app.request('/webhooks/whatsapp', { method: 'POST', body: '{}' })).status).toBe(404);
  });
});

describe('reading what Meta sends', () => {
  it('reads each kind of message, and only those sent to our number', () => {
    const one = (name: string) => parseWebhook(fixture(name), NUMBER_ID);
    expect(one('text')).toEqual([{ channel: 'whatsapp', id: expect.stringMatching(/^wamid\./), from: PHONE, content: { kind: 'text', text: 'Hola Ghostaff, vincular K7M2QX' } }]);
    expect(one('image')[0]!.content).toEqual({ kind: 'media', ref: '1003383421387256', mediaType: 'image/jpeg', name: 'Foto de WhatsApp.jpg', caption: 'Factura de la luz', voice: false });
    expect(one('voice')[0]!.content).toEqual({ kind: 'media', ref: '1288937135452419', mediaType: 'audio/ogg', name: 'Archivo de WhatsApp', caption: '', voice: true });
    expect(one('document')[0]!.content).toMatchObject({ kind: 'media', name: 'Contrato alquiler.pdf', mediaType: 'application/pdf', caption: 'El contrato' });
    expect(one('location')[0]!.content).toEqual({
      kind: 'text',
      text: 'Ubicación: Puerta del Sol, Plaza de la Puerta del Sol, Madrid\nhttps://maps.google.com/?q=40.4168,-3.7038',
    });
    expect(one('contacts')[0]!.content).toEqual({ kind: 'text', text: 'Contacto: Lucía Gestora · +34 911 22 33 44 · lucia@gestoria.es' });
    expect(one('unsupported')[0]!.content).toEqual({ kind: 'unsupported' });
    expect(one('reaction')).toEqual([]);
    expect(one('status')).toEqual([]);
    expect(one('other-number')).toEqual([]);
    expect(parseWebhook({ object: 'instagram', entry: [] }, NUMBER_ID)).toEqual([]);
    expect(parseWebhook(null, NUMBER_ID)).toEqual([]);
  });
});

describe('linking a sender', () => {
  it('links the sender with a live code and says where things will go, storing nothing', async () => {
    const { post, links, sentTexts, messages, kicked } = setup();
    expect((await post(fixture('text'))).status).toBe(200);
    expect(links.get(PHONE)).toEqual({ userId: ANA, spaceId: null });
    expect(sentTexts).toEqual([{ to: PHONE, text: REPLIES.linked('Personal') }]);
    expect(messages).toHaveLength(0);
    expect(kicked).toHaveLength(0);
  });

  it('says it is linked even when the spaces could not be read after spending the code', async () => {
    const { post, links, sentTexts } = setup({ spacesFailAfter: 0 });
    expect((await post(fixture('text'))).status).toBe(200);
    expect(links.get(PHONE)).toEqual({ userId: ANA, spaceId: null });
    expect(sentTexts).toEqual([{ to: PHONE, text: REPLIES.linked(null) }]);
  });

  it('keeps a forwarded text that only mentions linking as text', async () => {
    const { post, messages, sentTexts } = setup({ links: anaLinked() });
    await post(textBody('Hay que vincular cuenta nueva'));
    expect(sentTexts).toEqual([]);
    expect(messages[0]!.parts).toEqual([{ type: 'text', text: 'Hay que vincular cuenta nueva' }]);
  });

  it('says a spent or unknown code no longer works', async () => {
    const { post, sentTexts, links } = setup();
    await post(textBody('vincular ZZZZZZ'));
    expect(links.size).toBe(0);
    expect(sentTexts).toEqual([{ to: PHONE, text: REPLIES.badCode('whatsapp') }]);
  });

  it('stops trying codes after five from one sender in an hour', async () => {
    const { post, sentTexts } = setup();
    for (let i = 0; i < 6; i++) await post(textBody('vincular ZZZZZZ'));
    expect(sentTexts.map((s) => s.text)).toEqual([...Array(5).fill(REPLIES.badCode('whatsapp')), REPLIES.tooManyCodes]);
  });
});

describe('a sender who isn\'t linked', () => {
  it('gets one answer an hour and nothing they send is kept', async () => {
    const { post, sentTexts, messages, downloads } = setup({ media: { '1003383421387256': { bytes: new Uint8Array([1]), mediaType: 'image/jpeg' } } });
    await post(textBody('hola'));
    await post(fixture('image'));
    expect(sentTexts).toEqual([{ to: PHONE, text: REPLIES.stranger('whatsapp') }]);
    expect(messages).toHaveLength(0);
    expect(downloads).toHaveLength(0);
  });
});

describe('what a linked person sends', () => {
  it('writes a text into Dirección\'s chat of their personal space, as them, and starts the answer', async () => {
    const { post, messages, read, kicked } = setup({ links: anaLinked() });
    const body = fixture('forwarded-text');
    expect((await post(body)).status).toBe(200);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ threadId: CHAT, authorUserId: ANA, parts: [{ type: 'text', text: 'La reunión con el gestor es el jueves a las 10' }] });
    expect(read).toEqual(['wamid.TEXT2']);
    expect(kicked).toEqual([{ userId: ANA, threadId: CHAT, messageId: messages[0]!.id }]);
  });

  it('handles a message Meta sends twice once', async () => {
    const { post, messages, kicked } = setup({ links: anaLinked() });
    await post(fixture('forwarded-text'));
    expect((await post(fixture('forwarded-text'))).status).toBe(200);
    expect(messages).toHaveLength(1);
    expect(kicked).toHaveLength(1);
  });

  it('keeps a photo as a file with its caption', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2]);
    const { post, messages, files } = setup({ links: anaLinked(), media: { '1003383421387256': { bytes: jpeg, mediaType: 'image/jpeg' } } });
    await post(fixture('image'));
    expect(messages).toHaveLength(1);
    expect(docOf(messages[0]!)).toMatchObject({ name: 'Foto de WhatsApp.jpg', mediaType: 'image/jpeg', size: 5 });
    expect(messages[0]!.parts[1]).toEqual({ type: 'text', text: 'Factura de la luz' });
    expect(files.get(docOf(messages[0]!).path)).toEqual(jpeg);
    expect(docOf(messages[0]!).path).toBe(`${PERSONAL}/${CHAT}/${messages[0]!.id}/Foto-de-WhatsApp.jpg`);
  });

  it('keeps a document with its own name', async () => {
    const { post, messages } = setup({ links: anaLinked(), media: { '1557420121867823': { bytes: new Uint8Array([37, 80, 68, 70]), mediaType: 'application/pdf' } } });
    await post(fixture('document'));
    expect(docOf(messages[0]!)).toMatchObject({ name: 'Contrato alquiler.pdf', mediaType: 'application/pdf' });
  });

  it('keeps an audio as a voice note, still to be transcribed', async () => {
    const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53]);
    const { post, messages, audio, kicked } = setup({ links: anaLinked(), media: { '1288937135452419': { bytes: ogg, mediaType: 'audio/ogg; codecs=opus' } } });
    await post(fixture('voice'));
    expect(messages).toHaveLength(1);
    const v = voiceOf(messages[0]!);
    expect(v).toMatchObject({ type: 'voice', mediaType: 'audio/ogg', transcription: 'pending', durationMs: null });
    expect(v.path).toBe(`${PERSONAL}/${CHAT}/${messages[0]!.id}.ogg`);
    expect(audio.get(v.path)).toEqual(ogg);
    expect(kicked).toHaveLength(1);
  });

  it('turns a place and a contact into text', async () => {
    const { post, messages } = setup({ links: anaLinked() });
    await post(fixture('location'));
    await post(fixture('contacts'));
    expect(messages.map((m) => (m.parts[0] as { text: string }).text)).toEqual([
      'Ubicación: Puerta del Sol, Plaza de la Puerta del Sol, Madrid\nhttps://maps.google.com/?q=40.4168,-3.7038',
      'Contacto: Lucía Gestora · +34 911 22 33 44 · lucia@gestoria.es',
    ]);
  });

  it('says why something can\'t be kept, without downloading what isn\'t accepted', async () => {
    const big = new Uint8Array(26 * 1024 * 1024);
    const { post, messages, sentTexts, downloads, kicked } = setup({ links: anaLinked(), media: { '1557420121867823': { bytes: big, mediaType: 'application/pdf' } } });
    await post(fixture('video-3gpp'));
    await post(fixture('document'));
    await post(fixture('unsupported'));
    expect(messages).toHaveLength(0);
    expect(kicked).toHaveLength(0);
    expect(downloads).toEqual(['1557420121867823']);
    expect(sentTexts.map((s) => s.text)).toEqual([
      REPLIES.notSaved('este tipo de archivo todavía no lo guardo'),
      REPLIES.notSaved('pesa más de 25 MB'),
      REPLIES.notSaved('este tipo de mensaje todavía no lo guardo'),
    ]);
  });

  it('answers 503 when Meta fails to hand the file, and handles Meta\'s retry', async () => {
    const media: Setup['media'] = { '1003383421387256': new Error('whatsapp media answered 500') };
    const { post, messages } = setup({ links: anaLinked(), media });
    expect((await post(fixture('image'))).status).toBe(503);
    expect(messages).toHaveLength(0);
    media['1003383421387256'] = { bytes: new Uint8Array([0xff, 0xd8]), mediaType: 'image/jpeg' };
    expect((await post(fixture('image'))).status).toBe(200);
    expect(messages).toHaveLength(1);
  });

  it('goes to the first space they may talk in when they have no personal one', async () => {
    const { post, messages } = setup({ links: anaLinked(), spaces: [{ orgId: ACME, name: 'Acme', personal: false, mainAgentId: ACME_DIRECCION }] });
    await post(textBody('hola'));
    expect(messages[0]!.threadId).toBe(ACME_CHAT);
  });

  it('goes to the space the link names first', async () => {
    const { post, messages } = setup({ links: new Map([[PHONE, { userId: ANA, spaceId: ACME }]]) });
    await post(textBody('hola'));
    expect(messages[0]!.threadId).toBe(ACME_CHAT);
  });

  it('says so when they may talk to no Dirección', async () => {
    const { post, messages, sentTexts } = setup({ links: new Map([[PHONE, { userId: BEA, spaceId: null }]]), levels: { [BEA]: 'read' } });
    await post(textBody('hola'));
    expect(messages).toHaveLength(0);
    expect(sentTexts.map((s) => s.text)).toEqual([REPLIES.noSpace]);
  });
});

describe('the answer to a batch', () => {
  it('answers once, from the newest message\'s request; an older one\'s leaves it', async () => {
    const { post, kicked, batchDeps, asked, messages } = setup({ links: anaLinked() });
    await post(textBody('uno'));
    await post(textBody('dos'));
    expect(await answerBatch(batchDeps, kicked[0]!, { quietMs: 0 })).toEqual({ replied: false });
    expect(asked).toHaveLength(0);
    expect(await answerBatch(batchDeps, kicked[1]!, { quietMs: 0 })).toEqual({ replied: true });
    expect(asked).toHaveLength(1);
    expect(messages.filter((m) => m.authorKind === 'agent')).toHaveLength(1);
  });

  it('waits for the quiet time from when it started', async () => {
    const { post, kicked, batchDeps } = setup({ links: anaLinked() });
    await post(textBody('uno'));
    const t = 1000;
    const waited: number[] = [];
    await answerBatch(batchDeps, kicked[0]!, { quietMs: 5000, now: () => t, sleep: async (ms) => void waited.push(ms) });
    expect(waited).toEqual([5000]);
  });

  it('transcribes its voice note first, and a text\'s request leaves the answer to a note still being transcribed', async () => {
    const ogg = new Uint8Array([0x4f, 0x67]);
    const { post, kicked, batchDeps, messages, asked } = setup({ links: anaLinked(), media: { '1288937135452419': { bytes: ogg, mediaType: 'audio/ogg' } } });
    await post(fixture('voice'));
    await post(textBody('y esto también'));
    // The text's request runs while the note is still pending: it leaves the answer.
    expect(await answerBatch(batchDeps, kicked[1]!, { quietMs: 0, ...SOON })).toEqual({ replied: false });
    // The note's request transcribes it and answers, newer messages or not.
    expect(await answerBatch(batchDeps, kicked[0]!, { quietMs: 0, ...SOON })).toEqual({ replied: true });
    expect(voiceOf(messages[0]!).transcription).toBe('done');
    expect(messages[0]!.parts[1]).toEqual({ type: 'text', text: 'Recuérdame llamar al gestor' });
    expect(asked).toHaveLength(1);
  });

  it('is not held by a note left pending long ago', async () => {
    const ogg = new Uint8Array([0x4f, 0x67]);
    const { post, kicked, batchDeps, asked } = setup({ links: anaLinked(), media: { '1288937135452419': { bytes: ogg, mediaType: 'audio/ogg' } } });
    await post(fixture('voice'));
    await post(textBody('hola'));
    // The note's request never ran; ten minutes on, the text's still answers.
    expect(await answerBatch(batchDeps, kicked[1]!, { quietMs: 0, now: () => Date.parse('2026-12-01T10:10:00Z') })).toEqual({ replied: true });
    expect(asked).toHaveLength(1);
  });

  it('answers the batch when its note could not be transcribed', async () => {
    const { post, kicked, batchDeps, messages } = setup({ links: anaLinked(), transcript: new Error('vertex down'), media: { '1288937135452419': { bytes: new Uint8Array([1]), mediaType: 'audio/ogg' } } });
    await post(fixture('voice'));
    expect(await answerBatch(batchDeps, kicked[0]!, { quietMs: 0, ...SOON })).toEqual({ replied: true });
    expect(voiceOf(messages[0]!).transcription).toBe('failed');
  });

  it('answers Meta even when the answer could not be started, with the message kept', async () => {
    const { post, messages } = setup({ links: anaLinked(), kickFails: true });
    expect((await post(textBody('hola'))).status).toBe(200);
    expect(messages).toHaveLength(1);
  });

  it('answers its headers before the agent has written, and stays open until it has', async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const { post, kicked, replyFor, messages } = setup({ links: anaLinked(), gate });
    await post(textBody('hola'));
    const res = await replyFor(kicked[0]!);
    expect(res.status).toBe(200);
    expect(messages.filter((m) => m.authorKind === 'agent' && m.state === 'done')).toHaveLength(0);
    open();
    expect((await res.text()).trim()).toBe('ok');
    expect(messages.filter((m) => m.authorKind === 'agent' && m.state === 'done')).toHaveLength(1);
  });

  it('answers through POST /internal/channel-reply, only for the engine itself', async () => {
    const { post, kicked, replyFor, asked } = setup({ links: anaLinked() });
    await post(textBody('hola'));
    expect((await replyFor(kicked[0]!, 'other-id-token')).status).toBe(401);
    expect((await replyFor(kicked[0]!, 'nonsense')).status).toBe(401);
    expect((await replyFor({ ...kicked[0]!, threadId: 'not-a-uuid' })).status).toBe(400);
    const res = await replyFor(kicked[0]!);
    expect(res.status).toBe(200);
    expect((await res.text()).trim()).toBe('ok');
    expect(asked).toHaveLength(1);
  });
});

describe('the app\'s side', () => {
  it('offers the number to a signed-in person', async () => {
    const { app } = setup();
    expect((await app.request('/channels')).status).toBe(401);
    const res = await app.request('/channels', { headers: { Authorization: `Bearer token-${ANA}` } });
    expect(await res.json()).toEqual({ whatsapp: { number: '+15551234567' } });
  });
});

describe('the calls to Meta', () => {
  function meta(answers: Record<string, () => Response>) {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, ...(init ? { init } : {}) });
      const answer = Object.entries(answers).find(([prefix]) => url.startsWith(prefix));
      return answer ? answer[1]() : new Response('{}', { status: 404 });
    }) as typeof fetch;
    return { api: whatsappApi({ token: 'system-user-token', phoneNumberId: NUMBER_ID, fetch: f }), calls };
  }

  it('downloads a file with the token, from the URL Meta hands', async () => {
    const { api, calls } = meta({
      'https://graph.facebook.com/v23.0/1003383421387256': () => Response.json({ url: 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1', mime_type: 'image/jpeg', file_size: 3 }),
      'https://lookaside.fbsbx.com/': () => new Response(new Uint8Array([1, 2, 3])),
    });
    expect(await api.download('1003383421387256', 10)).toEqual({ bytes: new Uint8Array([1, 2, 3]), mediaType: 'image/jpeg' });
    expect(calls.map((c) => (c.init?.headers as Record<string, string>).Authorization)).toEqual(['Bearer system-user-token', 'Bearer system-user-token']);
  });

  it('refuses a file over the limit before and while downloading it', async () => {
    const { api, calls } = meta({ 'https://graph.facebook.com/': () => Response.json({ url: 'https://lookaside.fbsbx.com/x', mime_type: 'application/pdf', file_size: 100 }) });
    await expect(api.download('1', 10)).rejects.toMatchObject({ status: 413 });
    expect(calls).toHaveLength(1);
    const lying = meta({
      'https://graph.facebook.com/': () => Response.json({ url: 'https://lookaside.fbsbx.com/x', mime_type: 'application/pdf' }),
      'https://lookaside.fbsbx.com/': () => new Response(new Uint8Array(20)),
    });
    await expect(lying.api.download('1', 10)).rejects.toMatchObject({ status: 413 });
  });

  it('sends a text and the blue ticks from our number', async () => {
    const { api, calls } = meta({ [`https://graph.facebook.com/v23.0/${NUMBER_ID}/messages`]: () => Response.json({ messages: [{ id: 'wamid.OURS' }] }) });
    await api.sendText(PHONE, 'Listo.');
    await api.markRead('wamid.TEXT2');
    expect(calls.map((c) => JSON.parse(String(c.init?.body)))).toEqual([
      { messaging_product: 'whatsapp', recipient_type: 'individual', to: '34600111222', type: 'text', text: { body: 'Listo.', preview_url: false } },
      { messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.TEXT2' },
    ]);
  });

  it('throws naming only the call and its status', async () => {
    const { api } = meta({ 'https://graph.facebook.com/': () => new Response('{"error":{"message":"secret detail"}}', { status: 401 }) });
    await expect(api.sendText(PHONE, 'x')).rejects.toThrow('whatsapp send answered 401');
  });
});

describe('the engine calling itself', () => {
  it('posts the request with its own ID token and resolves once the answer has started', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let close!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('\n'));
        close = () => c.close();
      },
    });
    const kick = selfCall({
      url: 'https://engine.test',
      idToken: async () => 'engine-id-token',
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(body);
      }) as unknown as typeof fetch,
    });
    const req = { userId: ANA, threadId: CHAT, messageId: '40000000-0000-0000-0000-000000000001' };
    await kick(req);
    expect(calls[0]!.url).toBe('https://engine.test/internal/channel-reply');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer engine-id-token');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual(req);
    close();
  });

  it('throws when the engine refuses it', async () => {
    const kick = selfCall({ url: 'https://engine.test', idToken: async () => 't', fetch: (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch });
    await expect(kick({ userId: ANA, threadId: CHAT, messageId: CHAT })).rejects.toThrow('channel reply answered 401');
  });
});

describe('verifyChallenge', () => {
  it('needs the mode, the token and a challenge', () => {
    const q = (m: Record<string, string>) => (n: string) => m[n];
    expect(verifyChallenge(q({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': '42' }), VERIFY)).toBe('42');
    expect(verifyChallenge(q({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY }), VERIFY)).toBeNull();
    expect(verifyChallenge(q({ 'hub.mode': 'subscribe', 'hub.challenge': '42' }), VERIFY)).toBeNull();
  });
});
