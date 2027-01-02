// A person's push switches against a real Postgres, skipped unless one is given; CI's database lane gives
// one (`pnpm test:db`). The app's services change them as the person, and the engine's outbox store reads
// the daily summary's candidates with the hour they chose and without a company they switched off.
// It makes its own organisation, agent and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { createAgentAviso, deleteAgentAviso, getPushSettings, listAgentAvisos, listChatMarks, listProgramNames, setAvisoSwitch, setAgentFollow, setChatMute, setChatPinned, setChatUnread, setDailyPushHour, setProgramBell, setPushPaused, setPushSwitch } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseChatStore } from '../src/chatStore';
import { supabaseOutboxStore } from '../src/notify';
import { asPersonFactory } from '../src/settings';
import { accessToken } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('push settings, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const email = `push-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `ps-${orgId.slice(0, 8)}`, name: 'Avisos' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Redes', ghost: 'base', department: 'marketing', slug: 'redes' }),
      await admin.from('device_tokens').insert({ user_id: userId, token: `tok-${orgId}`, platform: 'android', bundle_id: 'ai.ghostaff.app.dev', time_zone: 'Europe/Madrid' }),
      await admin.from('decisions').insert({
        org_id: orgId, record_id: 'a', source_path: 'por-decidir/a.yaml', area: 'finanzas', kind: 'precio',
        question: '¿A?', context: 'ctx', proposed_by: 'finanzas', created_on: '2026-12-10',
      }),
    ]) {
      if (r.error) throw r.error;
    }
    const token = await accessToken(url!, key!, email);
    person = asPersonFactory(url!, key!)(token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  const mine = async () => (await supabaseOutboxStore(admin).dailyCandidates()).filter((c) => c.userId === userId);

  it('starts with everything on and the summary at 9', async () => {
    expect(await getPushSettings(person)).toEqual({ paused: false, dailyHour: 9, mutes: [], follows: [], chatMutes: [], avisoMutes: [], programBells: [] });
    expect(await mine()).toEqual([{ userId, timeZone: 'Europe/Madrid', dailyHour: 9, orgId, orgName: 'Avisos', waiting: 1, news: 0, newsAgent: null, newsAgentId: null }]);
  });

  it('keeps what the person switches, and the engine reads it', async () => {
    await setPushSwitch(person, { orgId, agentId, kind: 'reply', on: false });
    await setDailyPushHour(person, 7);
    await setPushPaused(person, true);
    expect(await getPushSettings(person)).toEqual({ paused: true, dailyHour: 7, mutes: [{ orgId, agentId, kind: 'reply' }], follows: [], chatMutes: [], avisoMutes: [], programBells: [] });
    expect(await mine()).toEqual([]);

    await setPushPaused(person, false);
    expect((await mine()).map((c) => c.dailyHour)).toEqual([7]);

    await setPushSwitch(person, { orgId, agentId: null, kind: 'daily', on: false });
    expect(await mine()).toEqual([]);
    await setPushSwitch(person, { orgId, agentId: null, kind: 'daily', on: true });
    await setPushSwitch(person, { orgId, agentId, kind: 'reply', on: true });
    expect((await getPushSettings(person)).mutes).toEqual([]);
  });

  it('keeps whether the person hears an agent, and reads it back', async () => {
    await setAgentFollow(person, agentId, true);
    expect((await getPushSettings(person)).follows).toEqual([{ orgId, agentId, on: true }]);
    await setAgentFollow(person, agentId, false);
    expect((await getPushSettings(person)).follows).toEqual([{ orgId, agentId, on: false }]);
    await expect(setAgentFollow(person, randomUUID(), true)).rejects.toMatchObject({ code: '42501' });
  });

  it('refuses an organisation the person is not in', async () => {
    await expect(setPushSwitch(person, { orgId: randomUUID(), agentId: null, kind: 'all', on: false })).rejects.toMatchObject({ code: '42501' });
    await expect(setChatMute(person, { orgId: randomUUID(), agentId: null, length: 'always' })).rejects.toMatchObject({ code: '42501' });
    await expect(setChatPinned(person, { orgId: randomUUID(), agentId, pinned: true })).rejects.toMatchObject({ code: '42501' });
  });

  // Equipo's «Silenciar» (chat-like-whatsapp.md, 2026-12-12): the push the engine drains is never queued while
  // the chat is silenced, and is again once its end has passed.
  it('queues no push from a silenced chat until its end passes', async () => {
    const chat = await person.rpc('chat_with', { target_agent: agentId, body: 'Hola' });
    if (chat.error) throw chat.error;
    const { thread_id: threadId, id: asked } = chat.data as { thread_id: string; id: string };
    const reply = async () => {
      const id = randomUUID();
      const r = await admin.from('messages').insert({ id, thread_id: threadId, org_id: orgId, author_kind: 'agent', author_agent: agentId, author_name: 'Redes', parts: [], state: 'done', reply_to: asked });
      if (r.error) throw r.error;
      const queued = await admin.from('push_outbox').select('id').eq('message_id', id).eq('user_id', userId);
      if (queued.error) throw queued.error;
      return queued.data.length;
    };

    expect(await reply()).toBe(1);
    await setChatMute(person, { orgId, agentId, length: 'eight_hours' });
    const { chatMutes } = await getPushSettings(person);
    expect(chatMutes).toHaveLength(1);
    expect(Date.parse(chatMutes[0]!.until!) - Date.now()).toBeGreaterThan(7.9 * 3_600_000);
    expect(await reply()).toBe(0);

    // Its end passes (the service role stands in for the clock).
    const ended = await admin.from('push_mutes').update({ until: new Date(Date.now() - 60_000).toISOString() }).eq('user_id', userId).eq('kind', 'chat');
    if (ended.error) throw ended.error;
    expect((await getPushSettings(person)).chatMutes).toEqual([]);
    expect(await reply()).toBe(1);

    await setChatMute(person, { orgId, agentId, length: 'always' });
    expect(await reply()).toBe(0);
    await setChatMute(person, { orgId, agentId, length: null });
    expect(await reply()).toBe(1);
  });

  it('pins, marks unread and reads the person\'s chats, theirs alone', async () => {
    await setChatPinned(person, { orgId, agentId, pinned: true });
    await setChatUnread(person, { orgId, agentId: null, unread: true });
    await setChatMute(person, { orgId, agentId: null, length: 'week' });
    const marks = await listChatMarks(person, orgId);
    expect(marks).toEqual(
      expect.arrayContaining([
        { agentId, pinnedAt: expect.any(String), unread: false, muted: null },
        { agentId: null, pinnedAt: null, unread: true, muted: expect.any(String) },
      ]),
    );
    expect(marks).toHaveLength(2);
    await setChatUnread(person, { orgId, agentId: null, unread: false });
    await setChatPinned(person, { orgId, agentId, pinned: false });
    await setChatMute(person, { orgId, agentId: null, length: null });
    expect(await listChatMarks(person, orgId)).toEqual([]);
  });
  // When an agent pings a person (agent-pings.md): what told nobody is counted in the summary, and a decision due
  // within a day tells at once, once.
  it('reads the news of a followed agent into the summary, and tells once of a decision due tomorrow', async () => {
    await setAgentFollow(person, agentId, true);
    const thread = await admin.from('threads').select('id').eq('agent_id', agentId).eq('kind', 'agent').single();
    if (thread.error) throw thread.error;
    const news = await admin.from('messages').insert({
      thread_id: thread.data.id, org_id: orgId, author_kind: 'agent', author_agent: agentId, author_name: 'Redes',
      parts: [{ type: 'text', text: 'La 0.50.0 sigue parada.\n<nivel>informa</nivel>' }], state: 'done',
    }).select('parts, ping').single();
    if (news.error) throw news.error;
    expect(news.data).toEqual({ parts: [{ type: 'text', text: 'La 0.50.0 sigue parada.' }], ping: 'informa' });
    expect(await mine()).toEqual([expect.objectContaining({ news: 1, newsAgent: 'Redes', newsAgentId: agentId })]);

    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    const decision = await admin.from('decisions').insert({
      org_id: orgId, agent_id: agentId, record_id: 'b', source_path: 'por-decidir/b.yaml', area: 'redes', kind: 'viral',
      question: '¿B?', context: 'ctx', proposed_by: 'redes', created_on: '2026-12-10', due_on: tomorrow,
    }).select('id').single();
    if (decision.error) throw decision.error;
    const store = supabaseOutboxStore(admin);
    const told = async () => {
      const r = await admin.from('push_outbox').select('title, body, data').eq('user_id', userId).eq('collapse_id', `due:${decision.data.id}`);
      if (r.error) throw r.error;
      return r.data;
    };
    expect(await store.queueDue()).toBeGreaterThanOrEqual(1);
    expect(await told()).toEqual([{ title: 'Redes', body: 'Te necesita', data: { kind: 'notice', orgId, route: '/decisiones' } }]);
    await store.queueDue();
    expect(await told()).toHaveLength(1);
  });

  it('makes an aviso as the person, switches it for them alone, gives it to the agent\'s prompt and deletes it (agent-pings.md)', async () => {
    const id = await createAgentAviso(person, { agentId, key: 'reel-publicado', label: 'Reel publicado' });
    expect(await listAgentAvisos(person, { agentId })).toEqual([{ id, orgId, agentId, key: 'reel-publicado', label: 'Reel publicado', createdBy: userId }]);
    expect(await listAgentAvisos(person, { orgId })).toHaveLength(1);
    expect((await supabaseChatStore(admin).agent(agentId))?.avisos).toEqual([{ key: 'reel-publicado', label: 'Reel publicado' }]);

    await setAvisoSwitch(person, id, false);
    expect(await getPushSettings(person)).toMatchObject({ mutes: [], avisoMutes: [id] });
    await setAvisoSwitch(person, id, true);
    expect((await getPushSettings(person)).avisoMutes).toEqual([]);

    await expect(createAgentAviso(person, { agentId, key: 'reel-publicado', label: 'Otro' })).rejects.toMatchObject({ code: '23505' });
    await setAvisoSwitch(person, id, false);
    await deleteAgentAviso(person, id);
    expect(await listAgentAvisos(person, { agentId })).toEqual([]);
    expect((await getPushSettings(person)).avisoMutes).toEqual([]);
  });

  it('turns a programme\'s bell on and off for the person, and a new episode queues their push (escuchar.md, decision 9)', async () => {
    const publish = async (title: string) => {
      const { data, error } = await admin.rpc('publish_episode', {
        target_agent: agentId, program_name: 'La Mesa', program_description: '', episode_title: title,
        episode_date: new Date().toISOString().slice(0, 10), episode_summary: 'Resumen',
        episode_audios: [{ lang: 'es', path: `${orgId}/t/a.mp3`, mediaType: 'audio/mpeg' }],
      });
      if (error) throw error;
      return data as { programId: string; episodeId: string };
    };
    const { programId } = await publish('Uno');
    expect(await listProgramNames(person, orgId)).toEqual([{ id: programId, agentId, name: 'La Mesa' }]);
    await setPushSwitch(person, { orgId, agentId: null, kind: 'all', on: true });
    await setProgramBell(person, programId, true);
    expect((await getPushSettings(person)).programBells).toEqual([programId]);

    const { episodeId } = await publish('Dos');
    const told = await admin.from('push_outbox').select('title, body, data').eq('user_id', userId).like('collapse_id', 'episode:%');
    if (told.error) throw told.error;
    expect(told.data).toEqual([{ title: 'La Mesa', body: 'Episodio 2 ya disponible', data: { kind: 'notice', orgId, route: `/programa/${programId}?episodio=${episodeId}` } }]);

    await setProgramBell(person, programId, false);
    expect((await getPushSettings(person)).programBells).toEqual([]);
  });
});
