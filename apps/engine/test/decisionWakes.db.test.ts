// The decisions whose agent the tick wakes (decisionWakes.ts, decision-model.md «Open»), on Postgres: only answers
// already in the record, asked in a chat, and claimed once. Skipped unless a Postgres is given; CI's database lane
// gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseRunWakeStore, supabaseWakeStore } from '../src/decisionWakes';
import { supabaseRecordStore } from '../src/recordStore';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('decisions to wake their agent, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const agent = randomUUID();
  const thread = randomUUID();
  const asked = randomUUID();
  const origin = randomUUID();
  let ana = '';
  const ids: { ready: string; notWritten: string; open: string; fromRecord: string } = { ready: randomUUID(), notWritten: randomUUID(), open: randomUUID(), fromRecord: randomUUID() };
  const now = new Date().toISOString();

  const row = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    org_id: org,
    agent_id: agent,
    record_id: `d-${id.slice(0, 8)}`,
    source_path: `por-decidir/d-${id.slice(0, 8)}.yaml`,
    area: 'finanzas',
    kind: 'pagar',
    question: '¿Pago la factura?',
    context: 'c',
    proposed_by: 'finanzas',
    created_on: '2026-12-09',
    recommendation: 'Pagarla hoy',
    ...extra,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    ana = u.data.user.id;
    const answered = { answer: 'ok', answered_by: ana, answered_by_name: 'Ana', answered_at: now, answer_source: 'app' };
    const steps = [
      () => admin.from('organizations').insert({ id: org, slug: `o-${run}`, name: 'Acme', kind: 'company', created_by: ana }),
      () => admin.from('agents').insert({ id: agent, org_id: org, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas' }),
      () => admin.from('threads').insert({ id: thread, org_id: org, agent_id: agent, title: 'Finanzas' }),
      () => admin.from('messages').insert({ id: asked, thread_id: thread, org_id: org, author_kind: 'person', author_user: ana, author_name: 'Ana', parts: [] }),
      () =>
        admin.from('messages').insert({ id: origin, thread_id: thread, org_id: org, author_kind: 'agent', author_agent: agent, author_name: 'Finanzas', parts: [], reply_to: asked }),
      () =>
        admin.from('decisions').insert([
          row(ids.ready, { ...answered, written_back_at: now, origin_message: origin }),
          // Still the person's to take back: not yet.
          row(ids.notWritten, { ...answered, origin_message: origin }),
          row(ids.open, { origin_message: origin }),
          // From a run or the record: no chat to wake.
          row(ids.fromRecord, { ...answered, written_back_at: now }),
        ]),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', org);
    if (ana) await admin.auth.admin.deleteUser(ana);
  });

  const mine = async () => (await supabaseWakeStore(admin).due(500)).filter((d) => (Object.values(ids) as string[]).includes(d.id));

  it('finds only an answer already in the record, asked in a chat, with where and by whom', async () => {
    expect(await mine()).toEqual([
      {
        id: ids.ready,
        yes: true,
        agentId: agent,
        threadId: thread,
        helperChat: false,
        brief: { id: ids.ready, question: '¿Pago la factura?', choices: ['Pagarla hoy', 'No'], answer: { what: 'Pagarla hoy', by: 'Ana', note: null }, closed: false },
        answeredBy: ana,
        askedBy: ana,
      },
    ]);
  });

  it('looks at one organisation alone when asked', async () => {
    const store = supabaseWakeStore(admin);
    expect((await store.due(500, org)).map((d) => d.id)).toEqual([ids.ready]);
    expect(await store.due(500, randomUUID())).toEqual([]);
  });

  it('knows an answer still to be written into the record, only as whoever gave it', async () => {
    const store = supabaseRecordStore(admin);
    const given = await store.givenAnswer(ana, ids.notWritten);
    expect(given?.orgId).toBe(org);
    expect(Date.parse(given!.answeredAt)).toBe(Date.parse(now));
    expect(await store.givenAnswer(randomUUID(), ids.notWritten)).toBeNull();
    expect(await store.givenAnswer(ana, ids.ready)).toBeNull();
    expect(await store.givenAnswer(ana, ids.open)).toBeNull();
  });

  it('says when the chat it was asked in is a helper’s of the agent that asked', async () => {
    const boss = randomUUID();
    const inHelper = randomUUID();
    const message = randomUUID();
    const steps = [
      () => admin.from('memberships').insert({ org_id: org, user_id: ana, role: 'owner', display_name: 'Ana' }),
      () => admin.from('agents').insert({ id: boss, org_id: org, name: 'Dirección', ghost: 'secretaria', department: 'direccion', reports_to: ana }),
      () => admin.from('messages').insert({ id: message, thread_id: thread, org_id: org, author_kind: 'agent', author_agent: boss, author_name: 'Dirección', parts: [] }),
      () => admin.from('decisions').insert(row(inHelper, { agent_id: boss, answer: 'ok', answered_by: ana, answered_by_name: 'Ana', answered_at: now, answer_source: 'app', written_back_at: now, origin_message: message })),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
    const found = async () => (await supabaseWakeStore(admin).due(500)).find((d) => d.id === inHelper);
    expect(await found()).toMatchObject({ agentId: boss, threadId: thread, helperChat: false });
    const { error } = await admin.from('agents').update({ reports_to: null, reports_to_agent: boss }).eq('id', agent);
    if (error) throw error;
    expect(await found()).toMatchObject({ helperChat: true });
    // Answered in the record, nobody signs it: the boss goes on for the person it answers to.
    const unsigned = await admin.from('decisions').update({ answered_by: null, answer_source: 'record' }).eq('id', inHelper);
    if (unsigned.error) throw unsigned.error;
    expect(await found()).toMatchObject({ answeredBy: null, askedBy: ana });
  });

  it('claims once: a second claim gets nothing, and it is no longer due', async () => {
    const store = supabaseWakeStore(admin);
    expect(await store.claim([ids.ready])).toEqual([ids.ready]);
    expect(await store.claim([ids.ready])).toEqual([]);
    expect(await mine()).toEqual([]);
    const { data } = await admin.from('decisions').select('agent_woken_at').eq('id', ids.ready).single<{ agent_woken_at: string | null }>();
    expect(data?.agent_woken_at).not.toBeNull();
  });
});

describe.skipIf(!url || !key)('decisions opened in the record that wake a run of their agent, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const agent = randomUUID();
  let ana = '';
  const ids = { ready: randomUUID(), resynced: randomUUID(), notWritten: randomUUID(), inFile: randomUUID(), fromChat: randomUUID(), open: randomUUID() };
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 60_000).toISOString();
  const row = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    org_id: org,
    agent_id: agent,
    record_id: `d-${id.slice(0, 8)}`,
    source_path: `por-decidir/d-${id.slice(0, 8)}.yaml`,
    area: 'desarrollo',
    kind: 'publicar',
    question: '¿Publico la versión?',
    context: 'c',
    proposed_by: 'releaser',
    created_on: '2026-12-13',
    recommendation: 'Publicarla',
    ...extra,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-run-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    ana = u.data.user.id;
    const answered = { answer: 'no', answered_by: ana, answered_by_name: 'Ana', answered_at: now, answer_source: 'app', answer_note: 'Mañana' };
    const thread = randomUUID();
    const origin = randomUUID();
    const steps = [
      () => admin.from('organizations').insert({ id: org, slug: `o-${run}`, name: 'Acme', kind: 'company', created_by: ana }),
      () => admin.from('agents').insert({ id: agent, org_id: org, name: 'Releaser', ghost: 'finanzas', department: 'finanzas' }),
      () => admin.from('threads').insert({ id: thread, org_id: org, agent_id: agent, title: 'Releaser' }),
      () => admin.from('messages').insert({ id: origin, thread_id: thread, org_id: org, author_kind: 'agent', author_agent: agent, author_name: 'Releaser', parts: [] }),
      () =>
        admin.from('decisions').insert([
          row(ids.ready, { ...answered, written_back_at: now }),
          // The sync after the write-back reads the answer from the file as the record's, and keeps who gave it.
          row(ids.resynced, { ...answered, answered_at: later, answer_source: 'record', written_back_at: later }),
          // Still the person's to take back: not yet.
          row(ids.notWritten, answered),
          // A `respuesta` already in the file: nobody answered it in the app.
          row(ids.inFile, { answer: 'ok', answered_by_name: 'Ana', answered_at: now, answer_source: 'record', written_back_at: now }),
          // Asked in a chat: the chat's wake has it.
          row(ids.fromChat, { ...answered, written_back_at: now, origin_message: origin }),
          row(ids.open),
        ]),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', org);
    if (ana) await admin.auth.admin.deleteUser(ana);
  });

  const mine = async () => (await supabaseRunWakeStore(admin).due(500)).filter((d) => (Object.values(ids) as string[]).includes(d.id));

  it('finds only an answer given in the app, already in the record (synced again or not), to a decision not asked in a chat', async () => {
    const brief = (id: string) => ({ id, question: '¿Publico la versión?', choices: ['Publicarla', 'No'], answer: { what: 'no', by: 'Ana', note: 'Mañana' }, closed: false });
    expect(await mine()).toEqual([
      { id: ids.ready, agentId: agent, answeredBy: ana, brief: brief(ids.ready) },
      { id: ids.resynced, agentId: agent, answeredBy: ana, brief: brief(ids.resynced) },
    ]);
  });

  it('looks at one organisation alone when asked', async () => {
    const store = supabaseRunWakeStore(admin);
    expect((await store.due(500, org)).map((d) => d.id)).toEqual([ids.ready, ids.resynced]);
    expect(await store.due(500, randomUUID())).toEqual([]);
  });

  it('claims once, and a released claim is due again', async () => {
    const store = supabaseRunWakeStore(admin);
    expect(await store.claim([ids.ready, ids.resynced])).toEqual(expect.arrayContaining([ids.ready, ids.resynced]));
    expect(await store.claim([ids.ready])).toEqual([]);
    expect(await mine()).toEqual([]);
    await store.release([ids.ready]);
    expect((await mine()).map((d) => d.id)).toEqual([ids.ready]);
    expect(await store.claim([ids.ready])).toEqual([ids.ready]);
  });

  it('keeps the run it starts under its own origin, with who answered', async () => {
    const { error } = await admin.from('agent_runs').insert({ org_id: org, agent_id: agent, origin: 'answer', answered_by: ana, brief: '[Pedí decidir: «¿Publico la versión?»; respondida: no, por Ana.]' });
    expect(error).toBeNull();
  });
});
