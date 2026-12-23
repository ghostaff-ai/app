import type { ChatMessage, MessagePart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { ChatAgent, ChatStore, ChatThreadHead, Level, ModelTurn, Writer } from '../src/chat';
import { type FileStore, keyName, safeName } from '../src/files';
import { NO_TOOLS } from '../src/tools';
import { NoteLimiter } from '../src/transcribe';
import { MemoryVault } from '../src/vault';

// Files in the chat (chat-like-whatsapp.md, phase 3).

const ORG = '10000000-0000-0000-0000-000000000001';
const AGENT = '20000000-0000-0000-0000-000000000001';
const CHAT = '30000000-0000-0000-0000-000000000009';
const GENERAL = '30000000-0000-0000-0000-000000000001';
const secretaria: ChatAgent = { id: AGENT, orgId: ORG, name: 'Secretaría', ghost: 'secretaria', department: 'direccion' };

function setup(levels: Record<string, Level> = { ana: 'talk', bea: 'read' }, broken: { put?: number; insert?: 'lost' | 'failed' } = {}, limiter?: NoteLimiter) {
  const messages: ChatMessage[] = [];
  const stored = new Map<string, Uint8Array>();
  const asked: ModelTurn[][] = [];
  const passedOn: boolean[] = [];
  const threads: ChatThreadHead[] = [
    { id: GENERAL, orgId: ORG, agentId: null, title: 'General' },
    { id: CHAT, orgId: ORG, agentId: AGENT, title: 'Secretaría' },
  ];
  const files: FileStore = {
    put: async (path, bytes) => {
      if (broken.put) {
        broken.put--;
        throw new Error('storage is down');
      }
      stored.set(path, bytes);
    },
    get: async (path) => stored.get(path) ?? Promise.reject(new Error('missing')),
    remove: async (path) => void stored.delete(path),
    addMessage: async (m) => {
      if (broken.insert === 'failed') throw new Error('the database is down');
      if (messages.some((x) => x.id === m.id)) throw Object.assign(new Error('duplicate key'), { code: '23505' });
      const msg: ChatMessage = { id: m.id, threadId: m.threadId, authorKind: 'person', authorUserId: m.userId, authorAgentId: null, authorName: 'Ana', parts: m.parts, state: 'done', steps: [], createdAt: new Date(2026, 10, 26, 10, messages.length).toISOString() };
      messages.push(msg);
      passedOn.push(m.passedOn);
      if (broken.insert === 'lost') throw new Error('the answer was lost');
      return msg;
    },
    quotePart: async () => null,
    message: async (id) => messages.find((m) => m.id === id) ?? null,
  };
  let working: string | null = null;
  const chat = {
    levelFor: async (_a: string, u: string) => levels[u] ?? 'none',
    threadLevelFor: async (_t: string, u: string) => levels[u] ?? 'none',
    thread: async (id: string) => threads.find((t) => t.id === id) ?? null,
    agent: async (id: string) => (id === AGENT ? secretaria : null),
    orgAgents: async () => [secretaria],
    org: async () => ({ name: 'Panadería', kind: 'company' as const, previewConnectors: [] }),
    memberNames: async () => ['Ana', 'Bea'],
    recentMessages: async (t: string) => messages.filter((m) => m.threadId === t),
    conversation: async (t: string) => ({ summary: null, messages: messages.filter((m) => m.threadId === t) }),
    saveSummary: async () => true,
    searchMessages: async () => [],
    // The reply is in the thread from the moment it starts, «working» and empty, as the database inserts it.
    startReply: async (_t: ChatThreadHead, _a: ChatAgent, _s: string[], o?: { replyTo?: string }) => {
      if (working) return null;
      working = `reply-${messages.length}`;
      messages.push({ id: working, threadId: CHAT, authorKind: 'agent', authorUserId: null, authorAgentId: AGENT, authorName: 'Secretaría', parts: [], state: 'working', steps: [], replyTo: o?.replyTo ?? null, createdAt: new Date(2026, 10, 26, 11, messages.length).toISOString() });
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
    agentChat: async () => CHAT,
    aiAccounts: async () => [{ id: 'key-1', provider: 'anthropic' as const }],
    recordAiUse: async () => {},
    proposeAction: async () => 'action-1',
  } as unknown as ChatStore;
  const write: Writer = async (req) => {
    asked.push(req.messages);
    req.onText('Visto.');
  };
  const app = createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
    chat: { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS, fileOf: (p) => files.get(p) },
    filesLimiter: limiter,
    accounts: {} as never,
    actions: {} as never,
    files,
  });
  const send = (thread: string, o: { user?: string; type?: string; name?: string; caption?: string; body?: Uint8Array<ArrayBuffer>; query?: string; to?: 'threads' | 'agents' } = {}) =>
    app.request(`/${o.to ?? 'threads'}/${thread}/files${o.query ?? ''}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer token-${o.user ?? 'ana'}`,
        'Content-Type': o.type ?? 'application/pdf',
        'X-File-Name': encodeURIComponent(o.name ?? 'presupuesto feria.pdf'),
        ...(o.caption ? { 'X-Caption': encodeURIComponent(o.caption) } : {}),
      },
      body: o.body ?? new Uint8Array([1, 2, 3]),
    });
  return { app, send, messages, passedOn, stored, asked };
}

const doc = (m: ChatMessage) => m.parts.find((p) => p.type === 'document') as MessagePart & { path: string; name: string; size: number; mediaType: string };

describe('POST /threads/:id/files', () => {
  it('stores a document in General with its caption, and nobody answers it', async () => {
    const { send, stored, asked, passedOn } = setup();
    const res = await send(GENERAL, { caption: 'El presupuesto de la feria' });
    expect(res.status).toBe(201);
    const { message, replied } = (await res.json()) as { message: ChatMessage; replied: boolean };
    expect(doc(message)).toMatchObject({ name: 'presupuesto feria.pdf', mediaType: 'application/pdf', size: 3 });
    expect(doc(message).path).toBe(`${ORG}/${GENERAL}/${message.id}/presupuesto-feria.pdf`);
    expect(message.parts[1]).toEqual({ type: 'text', text: 'El presupuesto de la feria' });
    // Its caption is written here, so it is the person's own.
    expect(passedOn).toEqual([false]);
    expect(stored.size).toBe(1);
    expect(replied).toBe(false);
    expect(asked).toEqual([]);
  });

  it('lets the agent see a photo sent to it', async () => {
    const { send, asked } = setup();
    const res = await send(CHAT, { type: 'image/jpeg', name: 'factura.jpg' });
    expect(((await res.json()) as { replied: boolean }).replied).toBe(true);
    const last = asked[0]![asked[0]!.length - 1]!;
    expect(last.images).toEqual([{ mediaType: 'image/jpeg', data: Buffer.from([1, 2, 3]).toString('base64') }]);
    expect(last.content).toMatch(new RegExp(`\\[Archivo: factura\\.jpg \\(image/jpeg, 1 kB\\), su enlace: /documentos/${ORG}/${CHAT}/[0-9a-f-]{36}/factura\\.jpg\\]`));
  });

  it('refuses what isn’t a file people send, someone who only reads, and a stranger', async () => {
    const { send, stored } = setup();
    expect((await send(GENERAL, { type: 'application/x-msdownload' })).status).toBe(415);
    expect((await send(GENERAL, { user: 'bea' })).status).toBe(403);
    expect((await send(GENERAL, { user: 'zoe' })).status).toBe(404);
    expect(stored.size).toBe(0);
  });

  it('keeps storage keys plain, the name as it was', () => {
    expect(keyName('Presupuesto cartelería.pdf')).toBe('Presupuesto-carteleria.pdf');
    expect(keyName('¿?')).toBe('archivo');
  });

  it('keeps names safe as a path', () => {
    expect(safeName('../../etc/passwd')).toBe('.._.._etc_passwd');
    expect(safeName('')).toBe('archivo');
    expect(safeName(`${'a'.repeat(200)}.pdf`)).toHaveLength(120);
    expect(safeName(`${'a'.repeat(200)}.pdf`).endsWith('.pdf')).toBe(true);
  });
});

describe('a file the phone sends again, with the id it gave it', () => {
  const FILE = '50000000-0000-4000-8000-000000000001';
  const query = `?id=${FILE}`;
  const one = () => new NoteLimiter({ max: 1, now: () => 0 });

  it('is stored under that id, once however many times it arrives, and counts once', async () => {
    const h = setup(undefined, {}, one());
    for (let i = 0; i < 2; i++) {
      const res = await h.send(GENERAL, { query });
      expect(res.status).toBe(201);
      expect(((await res.json()) as { message: ChatMessage }).message.id).toBe(FILE);
    }
    expect(h.messages).toHaveLength(1);
    expect(h.stored.size).toBe(1);
  });

  it('is answered as stored without waiting for the agent: the app asks for the reply, as for words', async () => {
    const h = setup();
    const res = await h.send(CHAT, { query });
    expect(((await res.json()) as { replied: boolean }).replied).toBe(false);
    expect(h.asked).toEqual([]);
  });

  it('goes to an agent, in its chat', async () => {
    const h = setup();
    const res = await h.send(AGENT, { to: 'agents', query, caption: 'Mira' });
    expect(res.status).toBe(201);
    const { message } = (await res.json()) as { message: ChatMessage };
    expect(message).toMatchObject({ id: FILE, threadId: CHAT });
    expect(doc(message).path).toBe(`${ORG}/${CHAT}/${FILE}/presupuesto-feria.pdf`);
    expect((await h.send(AGENT, { to: 'agents', query })).status).toBe(201);
    expect(h.messages).toHaveLength(1);
    expect((await h.send(AGENT, { to: 'agents' })).status).toBe(400);
    expect((await h.send(AGENT, { to: 'agents', query, user: 'bea' })).status).toBe(403);
    expect((await h.send(AGENT, { to: 'agents', query, user: 'zoe' })).status).toBe(404);
  });

  it('that was written though the database’s answer was lost keeps its file and answers with it', async () => {
    const h = setup(undefined, { insert: 'lost' });
    expect((await h.send(GENERAL, { query })).status).toBe(201);
    expect(h.messages).toHaveLength(1);
    expect(h.stored.size).toBe(1);
  });

  it('that wasn’t written leaves no file behind, and doesn’t count towards the hour’s limit', async () => {
    const broken: { put?: number; insert?: 'failed' } = { put: 1, insert: 'failed' };
    const h = setup(undefined, broken, one());
    expect((await h.send(GENERAL, { query })).status).toBe(500);
    expect((await h.send(GENERAL, { query })).status).toBe(500);
    expect(h.stored.size).toBe(0);
    broken.insert = undefined;
    expect((await h.send(GENERAL, { query })).status).toBe(201);
  });

  it('is refused when the id is someone else’s message, another chat’s, or no id at all', async () => {
    const h = setup({ ana: 'talk', leo: 'talk' });
    expect((await h.send(GENERAL, { query })).status).toBe(201);
    const leo = await h.send(GENERAL, { query, user: 'leo' });
    expect(leo.status).toBe(409);
    expect(await leo.json()).toMatchObject({ error: 'id_taken' });
    expect((await h.send(CHAT, { query })).status).toBe(409);
    expect((await h.send(GENERAL, { query: '?id=nope' })).status).toBe(400);
    expect(h.messages).toHaveLength(1);
    expect(h.stored.size).toBe(1);
  });

  it('is refused when somebody else is signed in by the time it arrives', async () => {
    const h = setup({ ana: 'talk', leo: 'talk' });
    const res = await h.send(GENERAL, { query: `${query}&sender=leo` });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'other_account' });
    expect(h.messages).toEqual([]);
    expect((await h.send(GENERAL, { query: `${query}&sender=ana` })).status).toBe(201);
  });
});
