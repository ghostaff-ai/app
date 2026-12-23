// An imported chat (20261213400000_chat_import.sql) through the engine's stores, against a real Postgres, skipped
// unless one is given; CI's database lane gives one (`pnpm test:db`). An old message is found by the search and by
// nothing else: not as something to answer, nor in an agent's window, nor in a day's summary.

import { randomUUID } from 'node:crypto';
import type { VoicePart } from '@ghostaff/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseChatStore } from '../src/chatStore';
import { supabaseGeneralStore } from '../src/generalDigest';
import { supabaseImportStore } from '../src/importNotes';
import { keepNote, supabaseVoiceNoteStore } from '../src/voiceNotes';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('an imported chat, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const users: string[] = [];
  let general: string;
  const yesterday = new Date(Date.now() - 86_400_000).toISOString();
  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  const note = (n: number) => ({ key: `telegram:group5:${n}`, at: yesterday, author: users[1]!, name: 'Bea T.' });
  const part = (id: string): VoicePart => ({ type: 'voice', path: `${orgId}/${general}/${id}.m4a`, mediaType: 'audio/mp4', durationMs: 4000, transcription: 'pending' });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const who of ['ana', 'bea']) {
      const { data, error } = await admin.auth.admin.createUser({ email: `${who}-${orgId}@example.test`, password: `pw-${randomUUID()}`, email_confirm: true });
      if (error) throw error;
      users.push(data.user.id);
    }
    check(await admin.from('organizations').insert({ id: orgId, slug: `i${orgId.slice(0, 8)}`, name: 'Panadería' }));
    check(
      await admin.from('memberships').insert([
        { org_id: orgId, user_id: users[0], role: 'owner', display_name: 'Ana' },
        { org_id: orgId, user_id: users[1], role: 'member', display_name: 'Bea' },
      ]),
    );
    general = await supabaseImportStore(admin).general(orgId);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it('writes a note once, with its date and its author, for an owner only', async () => {
    const imports = supabaseImportStore(admin);
    expect(await imports.imported(orgId, note(1).key)).toBeNull();
    const id = randomUUID();
    expect(await imports.write(users[0]!, orgId, note(1), id, part(id))).toBe(id);
    expect(await imports.imported(orgId, note(1).key)).toBe(id);
    expect(await imports.write(users[0]!, orgId, note(1), randomUUID(), part('x'))).toBe(id);
    const message = await supabaseVoiceNoteStore(admin).message(id);
    expect(message).toMatchObject({ threadId: general, authorUserId: users[1], authorName: 'Bea', parts: [part(id)] });
    expect(Date.parse(message!.createdAt)).toBe(Date.parse(yesterday));
    await expect(imports.write(users[1]!, orgId, note(2), randomUUID(), part('x'))).rejects.toMatchObject({ code: 'not_owner', status: 403 });
    await expect(imports.write(users[0]!, orgId, { ...note(2), key: 'nada' }, randomUUID(), part('x'))).rejects.toMatchObject({ code: 'bad_request', status: 400 });
    await expect(imports.write(users[0]!, orgId, { ...note(2), author: randomUUID() }, randomUUID(), part('x'))).rejects.toMatchObject({ code: 'bad_request' });
  });

  it('keeps a transcript over a later failure, and nothing on a deleted note', async () => {
    const imports = supabaseImportStore(admin);
    const voice = supabaseVoiceNoteStore(admin);
    const id = randomUUID();
    await imports.write(users[0]!, orgId, { ...note(3), forwarded: 'Reenviado de Molinos:' }, id, part(id));
    const before = { type: 'text' as const, text: 'Reenviado de Molinos:' };
    expect((await voice.message(id))!.parts).toEqual([before, part(id)]);
    expect((await voice.message(id))!.importKey).toBe(note(3).key);
    await voice.setParts(id, [before, { ...part(id), transcription: 'failed' }]);
    expect((await voice.message(id))!.parts[1]).toMatchObject({ transcription: 'failed' });
    const done = [before, { ...part(id), transcription: 'done' as const }, { type: 'text' as const, text: 'trigo' }];
    await voice.setParts(id, done);
    await voice.setParts(id, [before, { ...part(id), transcription: 'failed' }]);
    expect((await voice.message(id))!.parts).toEqual(done);
    check(await admin.from('messages').update({ parts: [], deleted_at: new Date().toISOString() }).eq('id', id));
    await voice.setParts(id, done);
    expect((await voice.message(id))!.parts).toEqual([]);
  });

  it('is not one of the notes the tick transcribes: those are the app’s own, still pending, in the window', async () => {
    const voice = supabaseVoiceNoteStore(admin);
    const kept: string[] = [];
    const keep = async (over: { passedOn?: boolean } = {}) => {
      const id = randomUUID();
      kept.push(id);
      await voice.addVoiceNote({ id, threadId: general, orgId, userId: users[1]!, part: part(id), passedOn: over.passedOn ?? false });
      return id;
    };
    const mine = await keep();
    await keep({ passedOn: true });
    const failed = await keep();
    await voice.setParts(failed, [{ ...part(failed), transcription: 'failed' }]);
    const deleted = await keep();
    check(await admin.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', deleted));
    const imported = randomUUID();
    await supabaseImportStore(admin).write(users[0]!, orgId, note(9), imported, part(imported));
    const ours = async (since: number, until: number) => {
      const found = await voice.leftBehind(new Date(Date.now() + since), new Date(Date.now() + until), 1000);
      const inOrg = check(await admin.from('messages').select('id').eq('org_id', orgId).in('id', found.map((f) => f.id)));
      return found.filter((f) => inOrg!.some((m) => m.id === f.id));
    };
    expect(await ours(-2 * 86_400_000, 60_000)).toEqual([{ id: mine, userId: users[1] }]);
    expect(await ours(-2 * 86_400_000, -60_000)).toEqual([]);
    expect(await ours(60_000, 120_000)).toEqual([]);
    // Out of General again, which the next test reads whole.
    check(await admin.from('messages').delete().in('id', [...kept, imported]));
  });

  it('is found by the search, and by nothing that would answer or summarise it', async () => {
    const imports = supabaseImportStore(admin);
    const id = (await imports.imported(orgId, note(1).key))!;
    await supabaseVoiceNoteStore(admin).setParts(id, [{ ...part(id), transcription: 'done' }, { type: 'text', text: '@Dirección pide harina' }]);
    const here = check(
      await admin
        .from('messages')
        .insert({ thread_id: general, org_id: orgId, author_kind: 'person', author_user: users[0], author_name: 'Ana', parts: [{ type: 'text', text: 'Hoy abrimos' }], created_at: yesterday })
        .select('id')
        .single(),
    ) as { id: string };

    const chat = supabaseChatStore(admin);
    const found = await chat.searchMessages(general, { words: ['harina'], since: null, until: null, max: 20 });
    expect(found.map((m) => m.id)).toEqual([id]);

    expect((await chat.recentMessages(general, 40)).map((m) => m.id)).toEqual([here.id]);
    expect((await chat.conversation(general, randomUUID())).messages.map((m) => m.id)).toEqual([here.id]);
    const digest = supabaseGeneralStore(admin, chat.searchMessages);
    const before = new Date(Date.parse(yesterday) - 1000).toISOString();
    expect((await digest.messagesBetween(general, before, new Date().toISOString())).map((m) => m.id)).toEqual([here.id]);
  });

  it('a note the phone sends twice with one id is one message, and keeps its audio', async () => {
    // CI's database lane has no storage: the bucket is stood in for, the messages are real.
    const audios = new Set<string>();
    const voice = { ...supabaseVoiceNoteStore(admin), putAudio: async (path: string) => void audios.add(path), removeAudio: async (path: string) => void audios.delete(path) };
    const n = { id: randomUUID(), userId: users[1]!, orgId, threadId: general, audio: new Uint8Array([1]), mimeType: 'audio/mp4', durationMs: 4000, passedOn: false };
    const both = await Promise.all([keepNote(voice, n), keepNote(voice, n)]);
    expect(both.map((m) => m.id)).toEqual([n.id, n.id]);
    expect(check(await admin.from('messages').select('id').eq('id', n.id))).toHaveLength(1);
    expect([...audios]).toEqual([`${orgId}/${general}/${n.id}.m4a`]);
    await expect(keepNote(voice, { ...n, userId: users[0]! })).rejects.toMatchObject({ code: '23505' });
    expect(audios.size).toBe(1);
  });
});
