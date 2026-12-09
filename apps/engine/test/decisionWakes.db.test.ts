// The decisions whose agent the tick wakes (decisionWakes.ts, decision-model.md «Open»), on Postgres: only answers
// already in the record, asked in a chat, and claimed once. Skipped unless a Postgres is given; CI's database lane
// gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseWakeStore } from '../src/decisionWakes';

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
        agentId: agent,
        threadId: thread,
        brief: { id: ids.ready, question: '¿Pago la factura?', choices: ['Pagarla hoy', 'No'], answer: { what: 'Pagarla hoy', by: 'Ana', note: null }, closed: false },
        answeredBy: ana,
        askedBy: ana,
      },
    ]);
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
