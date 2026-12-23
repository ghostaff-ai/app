// Escuchar against a real Postgres, skipped unless one is given; CI's database lane gives one (`pnpm test:db`
// against the local Supabase). episodes.test.ts and runner.test.ts drive fakes of this store; this checks the
// tables keep what they assume: publishing makes the programme once and replaces an episode published again, a
// chat's audios are found by their titles, the announcement lands in the chat, and a person lists the programmes,
// keeps their place and deletes an episode through the app's services. It makes its own organisation, agent and
// person, and removes them after.

import { randomUUID } from 'node:crypto';
import { addEpisodeComment, deleteEpisode, deleteEpisodeComment, listEpisodeComments, listPrograms, renameProgram, saveEpisodeProgress, voiceNoteUrl } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChatAgent } from '../src/chat';
import { commentParts, supabaseEpisodeCommentStore } from '../src/episodeComments';
import { readEpisodeFields, supabaseEpisodeStore } from '../src/episodes';
import type { JobDeps } from '../src/jobs';
import { type OutboxItem, postOutbox, supabaseRunOutboxStore } from '../src/runOutbox';
import { asPersonFactory } from '../src/settings';
import { BUCKET as VOICE_BUCKET } from '../src/voiceNotes';
import { accessToken } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('Escuchar, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const threadId = randomUUID();
  const email = `escuchar-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';
  const stored: string[] = [];
  const agent: ChatAgent = { id: agentId, orgId, name: 'Productor', ghost: 'base', department: 'marketing' };
  const fields = (o: Record<string, unknown> = {}) =>
    readEpisodeFields({ programa: 'La Mesa', titulo: 'Semana 1', fecha: '2026-12-07', resumen: 'Uno.', audios: { es: 'La Mesa (ES)', en: 'La Mesa (EN)' }, ...o });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `es-${orgId.slice(0, 8)}`, name: 'Escuchar' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Productor', ghost: 'base', department: 'marketing' }),
      await admin.from('threads').insert({ id: threadId, org_id: orgId, agent_id: agentId, kind: 'agent', title: 'Productor' }),
    ]) {
      if (r.error) throw r.error;
    }
    const token = await accessToken(url!, key!, email);
    person = asPersonFactory(url!, key!)(token);
  });

  afterAll(async () => {
    if (stored.length) await admin.storage.from(VOICE_BUCKET).remove(stored);
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('finds the agent’s audios in its chat by title, newest first, and publishes them as an episode', async () => {
    const store = supabaseEpisodeStore(admin);
    const audio = (title: string, path: string, at: string, durationMs: number | null = null) => ({
      thread_id: threadId,
      org_id: orgId,
      author_kind: 'agent',
      author_agent: agentId,
      author_name: 'Productor',
      parts: [{ type: 'audio', path, mediaType: 'audio/mpeg', durationMs, title }],
      state: 'done',
      created_at: at,
    });
    const inserted = await admin.from('messages').insert([
      audio('La Mesa (ES)', `${orgId}/${threadId}/old.mp3`, '2026-12-01T09:00:00Z'),
      audio('La Mesa (ES)', `${orgId}/${threadId}/es.mp3`, '2026-12-07T09:00:00Z', 598_786),
      audio('La Mesa (EN)', `${orgId}/${threadId}/en.mp3`, '2026-12-07T09:00:01Z'),
    ]);
    if (inserted.error) throw inserted.error;
    const found = await store.chatAudios(agent, ['La Mesa (ES)', 'La Mesa (EN)', 'Otro']);
    expect(Object.fromEntries(found)).toEqual({
      'La Mesa (ES)': { path: `${orgId}/${threadId}/es.mp3`, mediaType: 'audio/mpeg', durationMs: 598_786 },
      'La Mesa (EN)': { path: `${orgId}/${threadId}/en.mp3`, mediaType: 'audio/mpeg', durationMs: null },
    });

    const audios = [
      { lang: 'es', path: `${orgId}/${threadId}/es.mp3`, mediaType: 'audio/mpeg', durationMs: 598_786 },
      { lang: 'en', path: `${orgId}/${threadId}/en.mp3`, mediaType: 'audio/mpeg' },
    ];
    const first = await store.publish(agent, fields(), audios);
    expect(first.created).toBe(true);
    const again = await store.publish(agent, fields({ resumen: 'Uno, corregido.' }), [{ ...audios[0]!, sections: [{ name: 'La mesa', topic: 'Menos torneos', startMs: 0 }, { name: 'El envite', topic: null, startMs: 412_500 }] }, audios[1]!]);
    expect(again).toEqual({ programId: first.programId, episodeId: first.episodeId, created: false });
    await store.publish(agent, fields({ titulo: 'Semana 2', fecha: '2026-12-14', resumen: 'Dos.', decision: 'productor-torneos' }), audios.slice(0, 1));

    await store.announce(agent, threadId, 'Nuevo episodio de «La Mesa».');
    const { data: said } = await admin.from('messages').select('parts, ping, state').eq('thread_id', threadId).contains('parts', JSON.stringify([{ type: 'text' }]));
    expect(said).toEqual([{ parts: [{ type: 'text', text: 'Nuevo episodio de «La Mesa».' }], ping: 'informa', state: 'done' }]);
  });

  it('a person lists the programme with its episodes newest first, keeps their place, renames it and deletes an episode', async () => {
    const [program] = await listPrograms(person, orgId);
    expect(program).toMatchObject({ name: 'La Mesa', agentId, agent: { name: 'Productor', ghost: 'base' } });
    expect(program!.episodes.map((e) => [e.title, e.summary, e.audios.map((a) => a.lang), e.decisionRecordId, e.progress])).toEqual([
      ['Semana 2', 'Dos.', ['es'], 'productor-torneos', null],
      ['Semana 1', 'Uno, corregido.', ['es', 'en'], null, null],
    ]);
    const [two, one] = program!.episodes;
    // How long each is, null for one whose file didn't say.
    expect(one!.audios.map((a) => a.durationMs)).toEqual([598_786, null]);
    // Numbered as released; one published again keeps its number. Each audio with its own sections.
    expect([two!.number, one!.number]).toEqual([2, 1]);
    expect(one!.audios.map((a) => a.sections)).toEqual([[{ name: 'La mesa', topic: 'Menos torneos', startMs: 0 }, { name: 'El envite', topic: null, startMs: 412_500 }], []]);

    expect(await saveEpisodeProgress(person, one!.id, 61_400.6, false, 'en', 1_320_000.4)).toEqual({ positionMs: 61_401, heard: false, lang: 'en', durationMs: 1_320_000 });
    await saveEpisodeProgress(person, two!.id, 0, true, null, null);
    const after = (await listPrograms(person, orgId))[0]!;
    expect(after.episodes.map((e) => e.progress)).toEqual([
      { positionMs: 0, heard: true, lang: null, durationMs: null },
      { positionMs: 61_401, heard: false, lang: 'en', durationMs: 1_320_000 },
    ]);

    await renameProgram(person, program!.id, 'La Mesa de Órdago');
    await deleteEpisode(person, two!.id);
    const last = (await listPrograms(person, orgId))[0]!;
    expect(last.name).toBe('La Mesa de Órdago');
    expect(last.episodes.map((e) => e.title)).toEqual(['Semana 1']);

    // The agent's next episode goes into the same programme, under the name people gave it.
    const next = await supabaseEpisodeStore(admin).publish(agent, fields({ titulo: 'Semana 3', fecha: '2026-12-21' }), [{ lang: 'es', path: `${orgId}/${threadId}/es.mp3`, mediaType: 'audio/mpeg' }]);
    expect(next.programId).toBe(program!.id);
    expect((await listPrograms(person, orgId)).map((p) => [p.name, p.episodes.length])).toEqual([['La Mesa de Órdago', 2]]);
    // The deleted one's number, the last given, is not given again.
    expect((await listPrograms(person, orgId))[0]!.episodes.map((e) => e.number)).toEqual([3, 1]);
  });

  it('two episodes published at once take a number each', async () => {
    const store = supabaseEpisodeStore(admin);
    const audio = [{ lang: 'es', path: `${orgId}/${threadId}/es.mp3`, mediaType: 'audio/mpeg' }];
    await Promise.all(['a', 'b', 'c', 'd'].map((t) => store.publish(agent, fields({ programa: 'A la vez', titulo: t }), audio)));
    const program = (await listPrograms(person, orgId)).find((p) => p.name === 'A la vez')!;
    expect(program.episodes.map((e) => e.number)).toEqual([4, 3, 2, 1]);
  });

  it('a comment that tags an agent waits for its answer, is read whole by the engine, and is passed on once', async () => {
    const comments = supabaseEpisodeCommentStore(admin);
    const { episodeId } = await supabaseEpisodeStore(admin).publish(agent, fields({ titulo: 'Comentada' }), [
      { lang: 'es', path: `${orgId}/${threadId}/es.mp3`, mediaType: 'audio/mpeg', sections: [{ name: 'La mesa', topic: null, startMs: 0 }] },
    ]);
    const first = randomUUID();
    await addEpisodeComment(person, { id: first, episodeId, body: 'Vaya', atMs: 1500.4, lang: 'es', parentId: null });
    const id = randomUUID();
    const kept = await addEpisodeComment(person, { id, episodeId, body: '¿Y esto? @Productor', atMs: null, lang: null, parentId: first });
    expect(kept.map((c) => [c.authorKind, c.state, c.parentId])).toEqual([['person', 'done', first], ['agent', 'working', first]]);

    const read = (await comments.comment(id))!;
    expect(read).toMatchObject({ authorId: userId, authorName: 'Ana', atMs: 1500, episode: { program: expect.stringContaining('La Mesa'), title: 'Comentada', sections: [{ name: 'La mesa' }] }, thread: [{ authorName: 'Ana', person: true, body: 'Vaya' }], waiting: [{ agentId, passed: false }] });
    expect((await comments.comment(first))!.episode.sections).toEqual([{ name: 'La mesa', topic: null, startMs: 0 }]);
    // A long thread keeps the comment it hangs from, before its latest answers.
    for (let i = 0; i < 13; i++) await addEpisodeComment(person, { id: randomUUID(), episodeId, body: `r${i}`, atMs: null, lang: null, parentId: first });
    const last = randomUUID();
    await addEpisodeComment(person, { id: last, episodeId, body: '@Productor', atMs: null, lang: null, parentId: first });
    const long = (await comments.comment(last))!.thread.map((t) => t.body);
    expect([long[0], long.at(-1), long.length]).toEqual(['Vaya', 'r12', 13]);
    expect(await comments.pass(read.waiting[0]!.id, commentParts(read))).toEqual(expect.any(String));
    expect(await comments.pass(read.waiting[0]!.id, commentParts(read))).toBeNull();
    expect((await comments.comment(id))!.waiting[0]!.passed).toBe(true);
    expect(await comments.overdue()).not.toContain(id);

    await deleteEpisodeComment(person, first);
    const all = await listEpisodeComments(person, episodeId);
    expect(all).toHaveLength(18);
    expect(all.find((c) => c.id === first)).toMatchObject({ body: '', atMs: null, deletedAt: expect.any(String) });
  });

  // Through the run's door and out by the app's link, with the real bucket and its read rule: an episode published
  // this way was listed and could not be played (docs/incidents/2026-12-23-episodes-not-heard.md).
  it('a person hears, in each language, an episode a run left in its outbox', async () => {
    const outbox = supabaseRunOutboxStore(admin);
    const bytes = new TextEncoder().encode('ID3 una semana');
    const file = (title: string): OutboxItem => {
      const id = randomUUID();
      const path = `${orgId}/${threadId}/${id}.mp3`;
      return { id, threadId, bucket: VOICE_BUCKET, part: { type: 'audio', path, mediaType: 'audio/mpeg', durationMs: null, title } };
    };
    const files = [file('La Mesa (ES)'), file('La Mesa (EN)')];
    for (const f of files) {
      if (!('part' in f)) continue;
      await outbox.put(f.bucket, f.part.path, bytes, f.part.mediaType);
      stored.push(f.part.path);
    }
    const episode: OutboxItem = { id: randomUUID(), threadId, episode: fields({ programa: 'De una tarea' }) };
    const deps = { outbox, episodes: supabaseEpisodeStore(admin) } as unknown as JobDeps;
    expect(await postOutbox(deps, agent, randomUUID(), [...files, episode])).toBe(0);

    const program = (await listPrograms(person, orgId)).find((p) => p.name === 'De una tarea')!;
    const { audios } = program.episodes[0]!;
    expect(audios.map((a) => a.lang)).toEqual(['es', 'en']);
    for (const a of audios) {
      const res = await fetch(await voiceNoteUrl(person, a.path));
      expect(res.status).toBe(200);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    }
  });
});
