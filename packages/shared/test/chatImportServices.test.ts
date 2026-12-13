import { afterEach, describe, expect, it, vi } from 'vitest';
import { importChatMessages, importVoiceNote, listImportedMessages, messageFromRow } from '../src/services';

// Bringing a chat's export into General (chat-import.md): the calls the importer makes.

describe('importing a chat', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads everything already in, however many pages', async () => {
    const rows = Array.from({ length: 2300 }, (_, i) => ({ import_key: `telegram:user1:${i}`, author_user: i ? null : 'ana', transcription: i ? null : 'failed' }));
    const rpc = vi.fn((_fn: string, _args: unknown) => ({ range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }) }));
    const all = await listImportedMessages({ rpc } as never, 'o1', 'telegram:user1:');
    expect(all).toHaveLength(2300);
    expect(all[0]).toEqual({ key: 'telegram:user1:0', authorUserId: 'ana', transcription: 'failed' });
    expect(rpc).toHaveBeenCalledWith('imported_messages', { target_org: 'o1', prefix: 'telegram:user1:' });
  });

  it('throws what the database refuses', async () => {
    const error = { code: '42501', message: 'only an owner imports a chat' };
    await expect(importChatMessages({ rpc: async () => ({ data: null, error }) } as never, 'o1', [])).rejects.toBe(error);
    await expect(listImportedMessages({ rpc: () => ({ range: async () => ({ data: null, error }) }) } as never, 'o1', 'x')).rejects.toBe(error);
  });

  it('sends a voice note as a form, whose type the browser writes with its boundary', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ transcription: 'done' }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const voice = { key: 'telegram:user1:4', at: '2026-03-01T10:00:00.000Z', author: null, name: 'Bea', file: 'voice_messages/1.ogg', durationMs: 4000, forwarded: 'Reenviado de Molinos:' };
    await importVoiceNote({ url: 'https://engine.test', token: async () => 't' }, 'o1', voice, new Blob(['OggS']));
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://engine.test/orgs/o1/imported-notes');
    expect(init.headers).toEqual({ Authorization: 'Bearer t' });
    const form = init.body as FormData;
    expect(Object.fromEntries([...form].filter(([k]) => k !== 'audio'))).toEqual({ key: voice.key, at: voice.at, author: '', name: 'Bea', durationMs: '4000', forwarded: 'Reenviado de Molinos:' });
    expect(await (form.get('audio') as Blob).text()).toBe('OggS');
  });

  it('says which messages were imported', () => {
    const row = { id: 'm', thread_id: 't', author_kind: 'person' as const, author_user: null, author_agent: null, author_name: 'Bea', parts: [], created_at: '2026-03-01T10:00:00Z' };
    expect(messageFromRow({ ...row, import_key: 'telegram:user1:4' }).importKey).toBe('telegram:user1:4');
    expect(messageFromRow(row).importKey).toBeNull();
  });
});
