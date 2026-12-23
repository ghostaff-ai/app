import type { ChatMessage, MessagePart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { ChatAgent, ChatStore, ChatThreadHead, Level, ModelTurn, Writer } from '../src/chat';
import type { FileStore } from '../src/files';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';

// Sharing from another app to an agent (share-sheet.md).

const ORG = '10000000-0000-0000-0000-000000000001';
const AGENT = '20000000-0000-0000-0000-000000000001';
const CHAT = '30000000-0000-0000-0000-000000000009';
const direccion: ChatAgent = { id: AGENT, orgId: ORG, name: 'Dirección', ghost: 'secretaria', department: 'direccion' };

function setup(levels: Record<string, Level> = { ana: 'talk', bea: 'read' }) {
  const messages: ChatMessage[] = [];
  const stored = new Map<string, Uint8Array>();
  const asked: ModelTurn[][] = [];
  const passedOn: boolean[] = [];
  let opened = 0;
  const files: FileStore = {
    put: async (path, bytes) => void stored.set(path, bytes),
    get: async (path) => stored.get(path) ?? Promise.reject(new Error('missing')),
    remove: async (path) => void stored.delete(path),
    addMessage: async (m) => {
      const msg: ChatMessage = { id: m.id, threadId: m.threadId, authorKind: 'person', authorUserId: m.userId, authorAgentId: null, authorName: 'Ana', parts: m.parts, state: 'done', steps: [], createdAt: new Date(2026, 10, 30, 10, messages.length).toISOString() };
      messages.push(msg);
      passedOn.push(m.passedOn);
      return msg;
    },
    quotePart: async () => null,
    message: async (id) => messages.find((m) => m.id === id) ?? null,
  };
  let working: string | null = null;
  const chat = {
    levelFor: async (_a: string, u: string) => levels[u] ?? 'none',
    threadLevelFor: async (_t: string, u: string) => levels[u] ?? 'none',
    thread: async (id: string) => (id === CHAT ? { id: CHAT, orgId: ORG, agentId: AGENT, title: 'Dirección' } : null),
    agent: async (id: string) => (id === AGENT ? direccion : null),
    orgAgents: async () => [direccion],
    org: async () => ({ name: 'Personal', kind: 'personal' as const, previewConnectors: [] }),
    memberNames: async () => ['Ana'],
    recentMessages: async (t: string) => messages.filter((m) => m.threadId === t),
    conversation: async (t: string) => ({ summary: null, messages: messages.filter((m) => m.threadId === t) }),
    saveSummary: async () => true,
    searchMessages: async () => [],
    // The reply is in the thread from the moment it starts, «working» and empty, as the database inserts it.
    startReply: async (_t: ChatThreadHead, _a: ChatAgent, _s: string[], o?: { replyTo?: string }) => {
      if (working) return null;
      working = `reply-${messages.length}`;
      messages.push({ id: working, threadId: CHAT, authorKind: 'agent', authorUserId: null, authorAgentId: AGENT, authorName: 'Dirección', parts: [], state: 'working', steps: [], replyTo: o?.replyTo ?? null, createdAt: new Date(2026, 10, 30, 11, messages.length).toISOString() });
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
    agentChat: async () => {
      opened++;
      return CHAT;
    },
    aiAccounts: async () => [{ id: 'key-1', provider: 'anthropic' as const }],
    recordAiUse: async () => {},
    proposeAction: async () => 'action-1',
  } as unknown as ChatStore;
  const write: Writer = async (req) => {
    asked.push(req.messages);
    req.onText('Guardado.');
  };
  const app = createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
    chat: { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS, fileOf: (p) => files.get(p) },
    accounts: {} as never,
    actions: {} as never,
    files,
  });
  const share = (form: FormData, o: { user?: string; agent?: string } = {}) =>
    app.request(`/agents/${o.agent ?? AGENT}/shares`, { method: 'POST', headers: { Authorization: `Bearer token-${o.user ?? 'ana'}` }, body: form });
  return { share, messages, passedOn, stored, asked, opened: () => opened };
}

const file = (bytes: number[], type: string, name: string) => new File([new Uint8Array(bytes)], name, { type });
const docOf = (m: ChatMessage) => m.parts.find((p) => p.type === 'document') as MessagePart & { path: string; name: string; mediaType: string; width?: number };
type Answer = { messages: ChatMessage[]; replied: boolean };

describe('POST /agents/:id/shares', () => {
  it('writes one message per file, the comment on the first, and the agent answers once', async () => {
    const { share, stored, asked, messages, passedOn, opened } = setup();
    const form = new FormData();
    form.append('text', 'Para ideas de reels\nhttps://www.instagram.com/p/abc/');
    form.append('file', file([1, 2, 3], 'image/jpeg', 'foto-1.jpg'));
    form.append('file', file([4, 5], 'application/pdf', 'factura luz.pdf'));
    form.append('sizes', JSON.stringify([[2048, 1536], null]));
    const res = await share(form);
    expect(res.status).toBe(201);
    const answer = (await res.json()) as Answer;
    expect(answer.replied).toBe(true);
    expect(answer.messages).toHaveLength(2);
    const [photo, pdf] = answer.messages;
    expect(docOf(photo!)).toMatchObject({ name: 'foto-1.jpg', mediaType: 'image/jpeg', width: 2048, height: 1536 });
    expect(photo!.parts[1]).toEqual({ type: 'text', text: 'Para ideas de reels\nhttps://www.instagram.com/p/abc/' });
    expect(docOf(pdf!)).toMatchObject({ name: 'factura luz.pdf', mediaType: 'application/pdf' });
    expect(docOf(pdf!).width).toBeUndefined();
    expect(pdf!.parts).toHaveLength(1);
    expect(docOf(pdf!).path).toBe(`${ORG}/${CHAT}/${pdf!.id}/factura-luz.pdf`);
    expect(stored.size).toBe(2);
    expect(opened()).toBe(1);
    // Never the person's own words, whatever they say (messages.passed_on).
    expect(passedOn).toEqual([true, true]);
    expect(asked).toHaveLength(1);
    expect(asked[0]![asked[0]!.length - 1]!.images).toHaveLength(1);
    expect(messages.filter((m) => m.authorKind === 'agent')).toHaveLength(1);
  });

  it('writes a shared link alone as a text message', async () => {
    const { share, passedOn } = setup();
    const form = new FormData();
    form.append('text', 'https://www.instagram.com/reel/xyz/');
    const answer = (await (await share(form)).json()) as Answer;
    expect(answer.messages).toHaveLength(1);
    expect(answer.messages[0]!.parts).toEqual([{ type: 'text', text: 'https://www.instagram.com/reel/xyz/' }]);
    expect(passedOn).toEqual([true]);
  });

  it('refuses an empty share, a file people don’t send, and more than ten files', async () => {
    const { share, stored, messages } = setup();
    expect((await share(new FormData())).status).toBe(400);
    const exe = new FormData();
    exe.append('file', file([1], 'application/x-msdownload', 'a.exe'));
    expect((await share(exe)).status).toBe(415);
    const many = new FormData();
    for (let i = 0; i < 11; i++) many.append('file', file([1], 'image/jpeg', `${i}.jpg`));
    expect((await share(many)).status).toBe(413);
    expect(stored.size).toBe(0);
    expect(messages).toHaveLength(0);
  });

  it('refuses someone who only reads the agent, a stranger, and a body that isn’t multipart', async () => {
    const { share, stored } = setup();
    const form = new FormData();
    form.append('text', 'hola');
    expect((await share(form, { user: 'bea' })).status).toBe(403);
    expect((await share(form, { user: 'zoe' })).status).toBe(404);
    expect((await share(form, { agent: '20000000-0000-0000-0000-000000000099' })).status).toBe(404);
    expect(stored.size).toBe(0);
  });
});
