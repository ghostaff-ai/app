import type { ChatMessage, VoicePart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { ChatAgent, ChatStore, ChatThreadHead, Level, Writer } from '../src/chat';
import { Refusal } from '../src/connections';
import { NoteLimiter, type Transcriber } from '../src/transcribe';
import { LEFT_BEHIND_MS, transcribeLeftBehind, type VoiceNoteStore } from '../src/voiceNotes';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';

const ORG = '10000000-0000-0000-0000-000000000001';
const AGENT = '20000000-0000-0000-0000-000000000001';
const CHAT = '30000000-0000-0000-0000-000000000009';
const secretaria: ChatAgent = { id: AGENT, orgId: ORG, name: 'Secretaría', ghost: 'secretaria', department: 'direccion' };
const MISSING = '40000000-0000-0000-0000-000000000000';
const GENERAL = '30000000-0000-0000-0000-000000000001';

function setup(
  opts: {
    levels?: Record<string, Level>;
    transcriber?: Transcriber | null;
    voice?: 'off';
    limiter?: NoteLimiter;
    /** Fails the message's insert, as a database error would. `lost`: it was written, and only the answer was lost. */
    failInsert?: boolean | 'lost';
    /** How many times storing the audio fails before it works. */
    failAudio?: number;
  } = {},
) {
  const levels = opts.levels ?? { ana: 'talk', bea: 'talk', carla: 'read' };
  const messages: ChatMessage[] = [];
  const passedOn: boolean[] = [];
  const stored = new Map<string, { audio: Uint8Array; mimeType: string }>();
  const heard: Array<{ audio: Uint8Array; mimeType: string }> = [];
  // General, the people's chat, exists with the organisation (general-chat.md).
  const threads: ChatThreadHead[] = [{ id: GENERAL, orgId: ORG, agentId: null, title: 'General' }];
  const opened: string[] = [];
  const asked: unknown[] = [];

  let audioFailures = opts.failAudio ?? 0;
  const voice: VoiceNoteStore = {
    async putAudio(path, audio, mimeType) {
      if (audioFailures-- > 0) throw new Error('storage is down');
      stored.set(path, { audio, mimeType });
    },
    async getAudio(path) {
      const a = stored.get(path);
      if (!a) throw new Error('missing');
      return a.audio;
    },
    async removeAudio(path) {
      stored.delete(path);
    },
    async addVoiceNote(note) {
      if (opts.failInsert === true) throw new Error('insert failed');
      if (messages.some((x) => x.id === note.id)) throw new Error('duplicate key');
      const m: ChatMessage = {
        id: note.id,
        threadId: note.threadId,
        authorKind: 'person',
        authorUserId: note.userId,
        authorAgentId: null,
        authorName: note.userId === 'ana' ? 'Ana' : 'Bea',
        parts: [...(note.quote ? [note.quote] : []), ...(note.mentions ? [{ type: 'text', text: note.mentions }] : []), note.part],
        state: 'done',
        steps: [],
        createdAt: new Date(2026, 10, 23, 10, messages.length).toISOString(),
      };
      messages.push(m);
      passedOn.push(note.passedOn);
      if (opts.failInsert === 'lost') throw new Error('connection timed out');
      return m;
    },
    async message(id) {
      return messages.find((m) => m.id === id) ?? null;
    },
    async setParts(id, parts) {
      const m = messages.find((x) => x.id === id);
      if (m) m.parts = parts;
    },
    async leftBehind(since, until, limit) {
      const waits = (m: ChatMessage) => m.parts.some((p) => p.type === 'voice' && (p as VoicePart).transcription === 'pending');
      const at = (m: ChatMessage) => Date.parse(m.createdAt);
      return messages
        .filter((m) => m.authorUserId && !m.importKey && !m.deletedAt && waits(m) && at(m) >= since.getTime() && at(m) <= until.getTime())
        .slice(0, limit)
        .map((m) => ({ id: m.id, userId: m.authorUserId! }));
    },
    async quotePart(messageId, threadId) {
      const m = messages.find((x) => x.id === messageId && x.threadId === threadId);
      return m ? { type: 'quote', messageId: m.id, authorName: m.authorName, kind: 'voice', text: '' } : null;
    },
    async deleteMessageOf(messageId, userId) {
      const m = messages.find((x) => x.id === messageId && x.authorUserId === userId && !x.deletedAt);
      if (!m) throw new Refusal(404, 'not_found', 'message not found');
      const path = (m.parts.find((p) => p.type === 'voice') as { path?: string } | undefined)?.path ?? null;
      m.parts = [];
      m.deletedAt = new Date().toISOString();
      return path;
    },
  };

  let working: string | null = null;
  const chat: ChatStore = {
    levelFor: async (_a, u) => levels[u] ?? 'none',
    threadLevelFor: async (_t, u) => levels[u] ?? 'none',
    thread: async (id) => threads.find((t) => t.id === id) ?? null,
    agent: async (id) => (id === AGENT ? secretaria : null),
    orgAgents: async () => [secretaria],
    org: async () => ({ name: 'Panadería', kind: 'company' as const, previewConnectors: [] }),
    memberNames: async () => ['Ana', 'Bea'],
    recentMessages: async (t) => messages.filter((m) => m.threadId === t),
    conversation: async (t) => ({ summary: null, messages: messages.filter((m) => m.threadId === t) }),
    saveSummary: async () => true,
    searchMessages: async () => [],
    startReply: async () => {
      if (working) return null;
      working = `reply-${messages.length}`;
      return working;
    },
    updateReply: async (id, patch) => {
      if (patch.state && patch.state !== 'working') {
        working = null;
        messages.push({
          id,
          threadId: CHAT,
          authorKind: 'agent',
          authorUserId: null,
          authorAgentId: AGENT,
          authorName: 'Secretaría',
          parts: [{ type: 'text', text: patch.text ?? '' }],
          state: 'done',
          steps: [],
          createdAt: new Date(2026, 10, 23, 11, messages.length).toISOString(),
        });
      }
    },
    passToAgent: async (askedId, agentId, parts) => {
      const from = messages.find((m) => m.id === askedId)!;
      await chat.agentChat(agentId);
      messages.push({ ...from, id: `passed-${askedId}`, threadId: CHAT, parts });
      return `passed-${askedId}`;
    },
    deleteMessage: async () => {},
    touchThread: async () => {},
    agentChat: async (agentId) => {
      opened.push(agentId);
      if (!threads.some((t) => t.id === CHAT)) threads.push({ id: CHAT, orgId: ORG, agentId, title: 'Secretaría' });
      return CHAT;
    },
    aiAccounts: async () => [{ id: 'key-1', provider: 'anthropic' }],
    recordAiUse: async () => {},
    proposeAction: async () => 'action-1',
  };
  const write: Writer = async (req) => {
    asked.push(req.messages);
    req.onText('Apuntado.');
  };
  const fake: Transcriber = {
    async transcribe(audio, mimeType) {
      heard.push({ audio, mimeType });
      return 'Llama mañana al proveedor de harina.';
    },
  };
  const chatDeps = { chat, flushMs: 0, writerFor: async () => write, toolsFor: async () => NO_TOOLS };
  const app = createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
    chat: chatDeps,
    accounts: {} as never,
    actions: {} as never,
    voice: opts.voice === 'off' ? undefined : voice,
    transcriber: opts.transcriber === null ? undefined : (opts.transcriber ?? fake),
    transcribeLimiter: opts.limiter,
  });

  const send = (o: { user?: string; agent?: string; type?: string; body?: Uint8Array<ArrayBuffer>; duration?: string } = {}) =>
    app.request(`/agents/${o.agent ?? AGENT}/voice-notes${o.duration === undefined ? '?durationMs=4200' : o.duration}`, {
      method: 'POST',
      headers: { Authorization: `Bearer token-${o.user ?? 'ana'}`, 'Content-Type': o.type ?? 'audio/mp4' },
      body: o.body ?? new Uint8Array([1, 2, 3]),
    });
  const transcribe = (id: string, user = 'ana') =>
    app.request(`/voice-notes/${id}/transcribe`, { method: 'POST', headers: { Authorization: `Bearer token-${user}` } });
  const sent = async (o?: Parameters<typeof send>[0]) => {
    const res = await send(o);
    expect(res.status).toBe(201);
    return ((await res.json()) as { message: ChatMessage }).message;
  };
  const sendTo = (thread: string, query = '?durationMs=4200', user = 'ana') =>
    app.request(`/threads/${thread}/voice-notes${query}`, {
      method: 'POST',
      headers: { Authorization: `Bearer token-${user}`, 'Content-Type': 'audio/mp4' },
      body: new Uint8Array([1, 2, 3]),
    });
  const voicePart = (m: ChatMessage) => m.parts.find((p) => p.type === 'voice') as unknown as VoicePart;
  /** The minute tick, `ms` after `m` was written. */
  const tickAfter = (m: ChatMessage, ms: number) =>
    transcribeLeftBehind({ chat: chatDeps, voice, transcriber: opts.transcriber ?? fake }, new Date(Date.parse(m.createdAt) + ms));
  return { app, send, sent, sendTo, tickAfter, transcribe, messages, passedOn, stored, heard, opened, asked, voicePart };
}

describe('POST /agents/:id/voice-notes', () => {
  it('stores the audio and writes the note in the agent’s chat, still to be transcribed', async () => {
    const { sent, stored, messages, passedOn, opened, heard, voicePart } = setup();
    const message = await sent({ type: 'audio/mp4', body: new Uint8Array([7, 8, 9]) });
    expect(opened).toEqual(['20000000-0000-0000-0000-000000000001']);
    expect(message.threadId).toBe(CHAT);
    expect(message.authorUserId).toBe('ana');
    expect(message.parts).toHaveLength(1);
    expect(voicePart(message)).toEqual({
      type: 'voice',
      path: `${ORG}/${CHAT}/${message.id}.m4a`,
      mediaType: 'audio/mp4',
      durationMs: 4200,
      transcription: 'pending',
    });
    expect([...stored.get(voicePart(message).path)!.audio]).toEqual([7, 8, 9]);
    expect(stored.get(voicePart(message).path)!.mimeType).toBe('audio/mp4');
    expect(messages).toHaveLength(1);
    expect(heard).toHaveLength(0); // the transcript is the second call
    expect(passedOn).toEqual([false]);
  });

  it('names the file by the audio’s bare type, and drops a duration that makes no sense', async () => {
    const { sent, voicePart } = setup();
    const web = await sent({ type: 'audio/webm;codecs=opus', duration: '?durationMs=abc' });
    expect(voicePart(web).path).toMatch(/\.webm$/);
    expect(voicePart(web).mediaType).toBe('audio/webm');
    expect(voicePart(web).durationMs).toBeNull();
    const long = await sent({ duration: '?durationMs=99999999' });
    expect(voicePart(long).durationMs).toBeNull();
    const none = await sent({ duration: '' });
    expect(voicePart(none).durationMs).toBeNull();
  });

  it('needs someone who may talk to the agent', async () => {
    const { send, stored, opened } = setup();
    const reader = await send({ user: 'carla' });
    expect(reader.status).toBe(403);
    expect(await reader.json()).toMatchObject({ error: 'not_allowed' });
    expect((await send({ user: 'zoe' })).status).toBe(403);
    expect((await send({ agent: MISSING })).status).toBe(404);
    expect((await send({ agent: 'nope' })).status).toBe(400);
    expect(stored.size).toBe(0);
    expect(opened).toHaveLength(0);
  });

  it('takes only audio, up to 10 MB', async () => {
    const { send, stored } = setup();
    expect((await send({ type: 'text/plain' })).status).toBe(415);
    expect((await send({ body: new Uint8Array(10 * 1024 * 1024 + 1) })).status).toBe(413);
    expect((await send({ body: new Uint8Array() })).status).toBe(400);
    expect(stored.size).toBe(0);
  });

  it('limits each person to 30 notes an hour', async () => {
    const { send } = setup({ limiter: new NoteLimiter({ max: 2, now: () => 0 }) });
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(201);
    const over = await send();
    expect(over.status).toBe(429);
    expect(await over.json()).toMatchObject({ error: 'too_many' });
    expect((await send({ user: 'bea' })).status).toBe(201);
  });

  it('answers 503 when voice notes are off', async () => {
    for (const off of [setup({ transcriber: null }), setup({ voice: 'off' })]) {
      const res = await off.send();
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ error: 'transcription_off' });
    }
  });

  it('keeps no audio when the message could not be written', async () => {
    const { send, stored } = setup({ failInsert: true });
    expect((await send()).status).toBe(500);
    expect(stored.size).toBe(0);
  });
});

describe('a note the phone sends again, with the id it gave it', () => {
  const NOTE = '50000000-0000-4000-8000-000000000001';
  const again = `?durationMs=4200&id=${NOTE}`;

  it('is stored under that id, and once however many times it arrives', async () => {
    const h = setup({ limiter: new NoteLimiter({ max: 1, now: () => 0 }) });
    const first = await h.sendTo(GENERAL, again);
    expect(first.status).toBe(201);
    expect(((await first.json()) as { message: ChatMessage }).message.id).toBe(NOTE);
    // Over the limit by now: a note already stored doesn't count again.
    const second = await h.sendTo(GENERAL, again);
    expect(second.status).toBe(201);
    expect(((await second.json()) as { message: ChatMessage }).message.id).toBe(NOTE);
    expect(h.messages).toHaveLength(1);
    expect(h.stored.size).toBe(1);
  });

  it('works in an agent’s chat too', async () => {
    const h = setup();
    expect((await h.sent({ duration: again })).id).toBe(NOTE);
    expect((await h.sent({ duration: again })).id).toBe(NOTE);
    expect(h.messages).toHaveLength(1);
  });

  it('that was written though the database’s answer was lost keeps its audio and answers with it', async () => {
    const h = setup({ failInsert: 'lost' });
    const res = await h.sendTo(GENERAL, again);
    expect(res.status).toBe(201);
    expect(h.messages).toHaveLength(1);
    expect(h.stored.size).toBe(1);
  });

  it('that failed doesn’t count towards the hour’s limit', async () => {
    const h = setup({ failAudio: 2, limiter: new NoteLimiter({ max: 1, now: () => 0 }) });
    expect((await h.sendTo(GENERAL, again)).status).toBe(500);
    expect((await h.sendTo(GENERAL, again)).status).toBe(500);
    expect((await h.sendTo(GENERAL, again)).status).toBe(201);
  });

  it('is refused when somebody else is signed in by the time it arrives', async () => {
    const h = setup();
    const res = await h.sendTo(GENERAL, `${again}&sender=bea`);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'other_account' });
    expect(h.messages).toEqual([]);
    expect((await h.sendTo(GENERAL, `${again}&sender=ana`)).status).toBe(201);
  });

  it('is refused when the id is someone else’s message, another chat’s, or no id at all', async () => {
    const h = setup();
    expect((await h.sendTo(GENERAL, again)).status).toBe(201);
    const bea = await h.sendTo(GENERAL, again, 'bea');
    expect(bea.status).toBe(409);
    expect(await bea.json()).toMatchObject({ error: 'id_taken' });
    expect((await h.send({ duration: again })).status).toBe(409);
    expect((await h.sendTo(GENERAL, '?id=nope')).status).toBe(400);
    expect(h.messages).toHaveLength(1);
    expect(h.stored.size).toBe(1);
  });
});

describe('a note the app never asked to transcribe', () => {
  it('is transcribed by the tick, and the agent answers it', async () => {
    const h = setup();
    const note = await h.sent();
    expect(await h.tickAfter(note, LEFT_BEHIND_MS - 1000)).toBe(0); // the app's own call may still be running
    expect(h.voicePart(h.messages[0]!).transcription).toBe('pending');
    expect(await h.tickAfter(note, LEFT_BEHIND_MS + 1000)).toBe(1);
    expect(h.messages[0]!.parts[1]).toEqual({ type: 'text', text: 'Llama mañana al proveedor de harina.' });
    expect(h.messages.at(-1)).toMatchObject({ authorKind: 'agent', parts: [{ type: 'text', text: 'Apuntado.' }] });
    expect(await h.tickAfter(note, LEFT_BEHIND_MS + 60_000)).toBe(0);
    expect(h.heard).toHaveLength(1);
  });

  it('gets its words in General, where no agent answers', async () => {
    const h = setup();
    const { message } = (await (await h.sendTo(GENERAL)).json()) as { message: ChatMessage };
    expect(await h.tickAfter(message, LEFT_BEHIND_MS + 1000)).toBe(1);
    expect(h.voicePart(h.messages[0]!).transcription).toBe('done');
    expect(h.messages).toHaveLength(1);
  });

  it('that fails is marked «failed», doesn’t stop the next one and isn’t taken again', async () => {
    let calls = 0;
    const h = setup({
      transcriber: {
        async transcribe() {
          if (++calls === 1) throw new Refusal(502, 'provider_unavailable', 'Vertex AI answered 500');
          return 'La segunda.';
        },
      },
    });
    await h.sent();
    const second = await h.sent();
    expect(await h.tickAfter(second, LEFT_BEHIND_MS + 1000)).toBe(0);
    expect(await h.tickAfter(second, LEFT_BEHIND_MS + 2000)).toBe(1); // one a tick
    expect(h.messages.slice(0, 2).map((m) => h.voicePart(m).transcription)).toEqual(['failed', 'done']);
    expect(await h.tickAfter(second, LEFT_BEHIND_MS + 60_000)).toBe(0);
    expect(calls).toBe(2);
  });

  it('is left alone after two days', async () => {
    const h = setup();
    const note = await h.sent();
    expect(await h.tickAfter(note, 49 * 3_600_000)).toBe(0);
    expect(h.heard).toHaveLength(0);
  });
});

describe('POST /voice-notes/:id/transcribe', () => {
  it('puts the transcript after the audio and lets the agent answer it', async () => {
    const { sent, transcribe, messages, heard, asked, voicePart } = setup();
    const note = await sent({ body: new Uint8Array([5, 6]) });
    const res = await transcribe(note.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ transcription: 'done', replied: true });
    expect([...heard[0]!.audio]).toEqual([5, 6]);
    expect(heard[0]!.mimeType).toBe('audio/mp4');
    const stored = messages.find((m) => m.id === note.id)!;
    expect(voicePart(stored).transcription).toBe('done');
    expect(stored.parts[1]).toEqual({ type: 'text', text: 'Llama mañana al proveedor de harina.' });
    // The agent read the transcript, as if it were typed.
    expect(JSON.stringify(asked[0])).toMatch(/Ana \([^)]+\): Llama mañana al proveedor de harina\./);
    expect(messages.at(-1)).toMatchObject({ authorKind: 'agent', parts: [{ type: 'text', text: 'Apuntado.' }] });
  });

  it('leaves a transcribed note alone', async () => {
    const { sent, transcribe, heard } = setup();
    const note = await sent();
    await transcribe(note.id);
    const again = await transcribe(note.id);
    expect(await again.json()).toEqual({ transcription: 'done', replied: false });
    expect(heard).toHaveLength(1);
  });

  it('marks a note where nobody spoke «empty», and the agent stays quiet', async () => {
    const { sent, transcribe, messages, asked, voicePart } = setup({ transcriber: { transcribe: async () => '' } });
    const note = await sent();
    expect(await (await transcribe(note.id)).json()).toEqual({ transcription: 'empty', replied: false });
    expect(messages).toHaveLength(1);
    expect(voicePart(messages[0]!).transcription).toBe('empty');
    expect(messages[0]!.parts).toHaveLength(1);
    expect(asked).toHaveLength(0);
  });

  it('transcribes an imported note without anyone answering it: it is history', async () => {
    const h = setup();
    const note = await h.sent();
    h.messages[0]!.importKey = 'telegram:user1:1';
    expect(await (await h.transcribe(note.id)).json()).toEqual({ transcription: 'done', replied: false });
    expect(h.asked).toHaveLength(0);
  });

  it('marks a failed transcription «failed» and answers 502; a retry shows «pending» and then the text', async () => {
    let fail = true;
    const seen: string[] = [];
    const h = setup({
      transcriber: {
        async transcribe() {
          seen.push((h.voicePart(h.messages[0]!)).transcription);
          if (fail) throw new Refusal(502, 'provider_unavailable', 'Vertex AI answered 429');
          return 'A la segunda.';
        },
      },
    });
    const note = await h.sent();
    const first = await h.transcribe(note.id);
    expect(first.status).toBe(502);
    expect(await first.json()).toMatchObject({ error: 'provider_unavailable' });
    expect(h.voicePart(h.messages[0]!).transcription).toBe('failed');
    expect(h.asked).toHaveLength(0);
    fail = false;
    expect(await (await h.transcribe(note.id)).json()).toEqual({ transcription: 'done', replied: true });
    expect(seen).toEqual(['pending', 'pending']);
    expect(h.messages[0]!.parts[1]).toEqual({ type: 'text', text: 'A la segunda.' });
  });

  it('a lost audio is a failure too, not a crash', async () => {
    const h = setup();
    const note = await h.sent();
    h.stored.clear();
    expect((await h.transcribe(note.id)).status).toBe(502);
    expect(h.voicePart(h.messages[0]!).transcription).toBe('failed');
  });

  it('only for the note’s author: anyone else gets not found', async () => {
    const { sent, transcribe, heard } = setup();
    const note = await sent();
    expect((await transcribe(note.id, 'bea')).status).toBe(404);
    expect((await transcribe(MISSING)).status).toBe(404);
    expect((await transcribe('nope')).status).toBe(400);
    expect(heard).toHaveLength(0);
  });

  it('refuses a message that is not a voice note', async () => {
    const h = setup();
    const note = await h.sent();
    h.messages[0]!.parts = [{ type: 'text', text: 'Hola' }];
    expect((await h.transcribe(note.id)).status).toBe(400);
  });
});

describe('POST /threads/:id/voice-notes (General, general-chat.md)', () => {
  it('stores a note in General, and nobody answers it once transcribed', async () => {
    const { sendTo, transcribe, stored, opened, asked, voicePart } = setup();
    const res = await sendTo(GENERAL);
    expect(res.status).toBe(201);
    const { message } = (await res.json()) as { message: ChatMessage };
    expect(message.threadId).toBe(GENERAL);
    expect(voicePart(message).path).toBe(`${ORG}/${GENERAL}/${message.id}.m4a`);
    expect(stored.size).toBe(1);
    expect(opened).toEqual([]);
    expect(await (await transcribe(message.id)).json()).toEqual({ transcription: 'done', replied: false });
    expect(asked).toEqual([]);
  });

  it('a note tagged before recording reaches that agent, its mention kept before the audio', async () => {
    const { sendTo, transcribe, messages, asked } = setup();
    const res = await sendTo(GENERAL, `?durationMs=4200&mention=${AGENT}&mention=${MISSING}&mention=nope`);
    const { message } = (await res.json()) as { message: ChatMessage };
    expect(message.parts[0]).toEqual({ type: 'text', text: '@Secretaría' });
    expect(await (await transcribe(message.id)).json()).toEqual({ transcription: 'done', replied: true });
    const note = messages.find((m) => m.id === message.id)!;
    expect(note.parts.map((p) => p.type)).toEqual(['text', 'voice', 'text']);
    expect(JSON.stringify(asked[0])).toMatch(/Reenviado desde General, de Ana .*nota de voz: «@Secretaría/);
    expect(JSON.stringify(asked[0])).toContain('Llama mañana al proveedor de harina.');
  });

  it('keeps how loud the note was, for its waveform; a malformed one is dropped', async () => {
    const { sendTo, voicePart } = setup();
    const ok = (await (await sendTo(GENERAL, '?durationMs=4200&waveform=0459')).json()) as { message: ChatMessage };
    expect(voicePart(ok.message).waveform).toEqual([0, 4 / 9, 5 / 9, 1]);
    const bad = (await (await sendTo(GENERAL, '?durationMs=4200&waveform=12a')).json()) as { message: ChatMessage };
    expect(voicePart(bad.message).waveform).toBeUndefined();
  });

  it('needs someone who may write in that chat', async () => {
    const { sendTo, stored } = setup();
    expect((await sendTo(GENERAL, undefined, 'carla')).status).toBe(403);
    expect((await sendTo(GENERAL, undefined, 'zoe')).status).toBe(404);
    expect((await sendTo(MISSING)).status).toBe(404);
    expect((await sendTo('nope')).status).toBe(400);
    expect(stored.size).toBe(0);
  });
});

describe('DELETE /messages/:id (chat-like-whatsapp.md, phase 2)', () => {
  it('deletes your own voice note for everyone, its audio too; not someone else’s', async () => {
    const { sendTo, stored, messages, app } = setup();
    const { message } = (await (await sendTo(GENERAL)).json()) as { message: ChatMessage };
    expect(stored.size).toBe(1);
    const del = (user: string) => app.request(`/messages/${message.id}`, { method: 'DELETE', headers: { Authorization: `Bearer token-${user}` } });
    expect((await del('bea')).status).toBe(404);
    expect(stored.size).toBe(1);
    expect((await del('ana')).status).toBe(200);
    expect(stored.size).toBe(0);
    expect(messages.find((m) => m.id === message.id)?.parts).toEqual([]);
  });

  it('quotes the message of the same chat a note replies to', async () => {
    const { sendTo } = setup();
    const first = ((await (await sendTo(GENERAL)).json()) as { message: ChatMessage }).message;
    const reply = ((await (await sendTo(GENERAL, `?durationMs=4200&quote=${first.id}`)).json()) as { message: ChatMessage }).message;
    expect(reply.parts[0]).toMatchObject({ type: 'quote', messageId: first.id, authorName: 'Ana' });
  });
});
