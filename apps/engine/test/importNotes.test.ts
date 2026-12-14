import type { ChatMessage, VoicePart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Refusal } from '../src/connections';
import type { ImportStore } from '../src/importNotes';
import { NoteLimiter } from '../src/transcribe';
import { MemoryVault } from '../src/vault';
import type { VoiceNoteStore } from '../src/voiceNotes';

// Importing a voice note (importNotes.ts, chat-import.md). Its SQL, and that only an owner may, is
// chat_import.test.sql's and chatImport.db.test.ts's; the conversion, audioConvert.test.ts's.

const ORG = '10000000-0000-0000-0000-000000000001';
const GENERAL = '30000000-0000-0000-0000-000000000001';
const BEA = '00000000-0000-0000-0000-00000000000b';
const KEY = 'telegram:channel77:4';

function setup(o: { limiter?: NoteLimiter; off?: boolean; transcribe?: () => Promise<string>; raced?: boolean; lost?: 'answer' | 'write'; convert?: (ogg: Uint8Array) => Promise<Uint8Array> } = {}) {
  const messages = new Map<string, ChatMessage>();
  const byKey = new Map<string, string>();
  const stored = new Map<string, Uint8Array>();
  const written: unknown[] = [];
  let converted = 0;
  let heard = 0;
  const put = (id: string, key: string, part: VoicePart) => {
    messages.set(id, { id, threadId: GENERAL, authorKind: 'person', authorUserId: BEA, authorAgentId: null, authorName: 'Bea', parts: [part], state: 'done', steps: [], createdAt: '2026-03-01T10:00:00Z', importKey: key });
    byKey.set(key, id);
  };
  const voice = {
    putAudio: async (path, audio) => void stored.set(path, audio),
    getAudio: async (path) => stored.get(path)!,
    removeAudio: async (path) => void stored.delete(path),
    message: async (id) => messages.get(id) ?? null,
    // As the database: what is transcribed stays (chatImport.db.test.ts).
    setParts: async (id, parts) => {
      const m = messages.get(id)!;
      if (!m.parts.some((p) => p.type === 'voice' && p.transcription === 'done')) m.parts = parts;
    },
  } as Partial<VoiceNoteStore> as VoiceNoteStore;
  const asHistory: boolean[] = [];
  const imports: ImportStore = {
    general: async () => GENERAL,
    imported: async (_org, key) => byKey.get(key) ?? null,
    write: async (importer, orgId, note, id, part) => {
      written.push({ importer, orgId, note });
      if (o.raced) {
        stored.set('other', new Uint8Array([9]));
        put('other', note.key, { ...part, path: 'other' });
        return 'other';
      }
      if (o.lost === 'write') throw new Error('gone');
      put(id, note.key, part);
      if (o.lost === 'answer') throw new Error('gone');
      return id;
    },
  };
  const app = createApp({
    store: { membership: async (_org: string, user: string) => (user === 'ana' ? { role: 'owner' } : user === 'bea' ? { role: 'member' } : null) } as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => t.slice(6),
    // Answering a chat would need all of this: an import never does.
    chat: {} as never,
    accounts: {} as never,
    actions: {} as never,
    voice,
    imports: o.off ? undefined : imports,
    transcriber: {
      transcribe: async (_audio, _type, opts) => {
        heard += 1;
        asHistory.push(!!opts?.history);
        return o.transcribe ? o.transcribe() : 'Pide harina.';
      },
    },
    toM4a: async (ogg) => {
      converted += 1;
      return o.convert ? o.convert(ogg) : new Uint8Array([...ogg, 0]);
    },
    importLimiter: o.limiter,
  });
  const send = (over: Record<string, string | Blob | null> = {}, user = 'ana') => {
    const form = new FormData();
    const fields = { key: KEY, at: '2026-03-01T10:00:00.000Z', author: BEA, name: 'Bea', durationMs: '90000', audio: new Blob([new Uint8Array([1, 2])]), ...over };
    for (const [k, v] of Object.entries(fields)) if (v !== null) form.set(k, v);
    return app.request(`/orgs/${ORG}/imported-notes`, { method: 'POST', headers: { Authorization: `Bearer token-${user}` }, body: form });
  };
  return { send, messages, stored, written, counts: () => ({ converted, heard }), asHistory, partOf: (id: string) => messages.get(id)!.parts[0] as VoicePart };
}

describe('POST /orgs/:orgId/imported-notes', () => {
  it('keeps the note as m4a in General, as it was sent, with its transcript', async () => {
    const s = setup();
    const res = await s.send();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ transcription: 'done' });
    // Behind any note someone just spoke (liveFirst).
    expect(s.asHistory).toEqual([true]);
    expect(s.written).toEqual([{ importer: 'ana', orgId: ORG, note: { key: KEY, at: '2026-03-01T10:00:00.000Z', author: BEA, name: 'Bea' } }]);
    const [id, message] = [...s.messages][0]!;
    expect(message.parts).toEqual([
      { type: 'voice', path: `${ORG}/${GENERAL}/${id}.m4a`, mediaType: 'audio/mp4', durationMs: 90_000, transcription: 'done' },
      { type: 'text', text: 'Pide harina.' },
    ]);
    expect([...s.stored]).toEqual([[`${ORG}/${GENERAL}/${id}.m4a`, new Uint8Array([1, 2, 0])]]);
  });

  it('does nothing more for one already transcribed, or deleted since', async () => {
    const s = setup();
    await s.send();
    expect(await (await s.send()).json()).toEqual({ transcription: 'done' });
    [...s.messages.values()][0]!.parts = [];
    expect(await (await s.send()).json()).toEqual({ transcription: null });
    expect(s.counts()).toEqual({ converted: 1, heard: 1 });
    expect(s.messages.size).toBe(1);
  });

  it('only transcribes again one whose transcription failed', async () => {
    let fail = true;
    const s = setup({ transcribe: async () => { if (fail) throw new Refusal(502, 'provider_unavailable', 'no'); return 'Ahora sí.'; } });
    expect((await s.send()).status).toBe(502);
    expect(s.partOf([...s.messages.keys()][0]!).transcription).toBe('failed');
    fail = false;
    expect(await (await s.send()).json()).toEqual({ transcription: 'done' });
    expect(s.counts()).toEqual({ converted: 1, heard: 2 });
    expect(s.stored.size).toBe(1);
  });

  it('says the transcription service is busy, so the screen sends the same note again, once', async () => {
    let busy = true;
    const s = setup({ transcribe: async () => { if (busy) throw new Refusal(503, 'provider_busy', 'Vertex AI answered 429'); return 'Ahora sí.'; } });
    const first = await s.send();
    expect(first.status).toBe(503);
    expect(await first.json()).toMatchObject({ error: 'provider_busy' });
    busy = false;
    expect(await (await s.send()).json()).toEqual({ transcription: 'done' });
    expect(s.messages.size).toBe(1);
    expect(s.stored.size).toBe(1);
  });

  it('drops its copy of the audio when the same note came in meanwhile', async () => {
    const s = setup({ raced: true });
    expect((await s.send()).status).toBe(200);
    expect([...s.stored.keys()]).toEqual(['other']);
  });

  it('keeps the audio of a message that was written though its answer was lost, and not of one that wasn’t', async () => {
    const answer = setup({ lost: 'answer' });
    expect(await (await answer.send()).json()).toEqual({ transcription: 'done' });
    expect(answer.stored.size).toBe(1);
    const write = setup({ lost: 'write' });
    expect((await write.send()).status).toBe(500);
    expect(write.stored.size + write.messages.size).toBe(0);
  });

  it('keeps the transcript when another call for the same note fails after it', async () => {
    const hear: Array<{ say: (t: string) => void; fail: (e: Error) => void }> = [];
    const s = setup({ transcribe: () => new Promise((say, fail) => hear.push({ say, fail })) });
    const until = async (n: number) => { while (hear.length < n) await new Promise((r) => setTimeout(r, 1)); };
    const one = s.send();
    await until(1);
    const two = s.send();
    await until(2);
    hear[0]!.say('Pide harina.');
    await one;
    hear[1]!.fail(new Error('no'));
    expect((await two).status).toBe(502);
    expect([...s.messages.values()][0]!.parts).toMatchObject([{ transcription: 'done' }, { text: 'Pide harina.' }]);
  });

  it('says whose words a forwarded note has', async () => {
    const s = setup();
    await s.send({ forwarded: 'Reenviado de Molinos:' });
    expect(s.written).toMatchObject([{ note: { forwarded: 'Reenviado de Molinos:' } }]);
  });

  it('signs a sender who is no member with their name', async () => {
    const s = setup();
    await s.send({ author: '', name: 'Proveedor' });
    expect(s.written).toMatchObject([{ note: { author: null, name: 'Proveedor' } }]);
  });

  it('is an owner’s', async () => {
    const s = setup();
    expect((await s.send({}, 'bea')).status).toBe(403);
    expect((await s.send({}, 'zoe')).status).toBe(403);
    expect(s.counts()).toEqual({ converted: 0, heard: 0 });
  });

  it('says what is wrong with a note, and keeps nothing of it', async () => {
    const s = setup();
    for (const over of [{ key: '' }, { at: 'ayer' }, { author: 'Bea' }, { audio: null }, { audio: new Blob([]) }] as Array<Record<string, string | Blob | null>>) expect((await s.send(over)).status).toBe(400);
    expect((await s.send({ audio: new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]) })).status).toBe(413);
    expect((await s.send({ audio: new Blob([new Uint8Array(12 * 1024 * 1024)]) })).status).toBe(413);
    const bad = setup({ convert: async () => { throw new Refusal(422, 'bad_audio', 'no'); } });
    expect((await bad.send()).status).toBe(422);
    expect(s.stored.size + bad.stored.size + bad.messages.size).toBe(0);
  });

  it('drops a length that makes no sense', async () => {
    const s = setup();
    await s.send({ durationMs: '-4' });
    expect(s.partOf([...s.messages.keys()][0]!).durationMs).toBeNull();
  });

  it('stops a runaway client, counting only the notes there was something to do for', async () => {
    const s = setup({ limiter: new NoteLimiter({ max: 1, now: () => 0 }) });
    expect((await s.send()).status).toBe(200);
    expect((await s.send()).status).toBe(200);
    expect((await s.send({ key: 'telegram:channel77:5' })).status).toBe(429);
  });

  it('answers 503 when voice notes are off', async () => {
    expect((await setup({ off: true }).send()).status).toBe(503);
  });
});
