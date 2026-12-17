// Usage data (usage-data.md): one Madrid day's counts and events as the database gives them to the
// nightly export. Skipped unless a Postgres is given; CI's database lane gives one (`pnpm test:db`).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseUsageStore, type UsageCount } from '../src/usageExport';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('a day of usage, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const agent = randomUUID();
  const thread = randomUUID();
  let user = '';
  let actor = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    user = u.data.user.id;
    const steps = [
      () => admin.from('organizations').insert({ id: org, slug: `o-${run}`, name: 'Acme', kind: 'company', created_by: user, created_at: '2001-03-01T09:00:00Z' }),
      () => admin.from('memberships').upsert({ org_id: org, user_id: user, role: 'owner', display_name: 'Ana', created_at: '2001-03-01T09:00:00Z' }),
      () => admin.from('agents').insert({ id: agent, org_id: org, name: 'Dirección', ghost: 'secretaria', department: 'direccion', created_at: '2001-03-01T09:00:00Z' }),
      () => admin.from('threads').insert({ id: thread, org_id: org, agent_id: agent, title: 'Dirección', created_at: '2001-03-15T10:00:00Z' }),
      () =>
        admin.from('messages').insert([
          // 23:30 in Madrid on the 15th (UTC+1 in March 2001 before the change): still the 15th.
          { thread_id: thread, org_id: org, author_kind: 'person', author_user: user, author_name: 'Ana', parts: [{ type: 'text', text: 'secreto' }], created_at: '2001-03-15T22:30:00Z' },
          { thread_id: thread, org_id: org, author_kind: 'person', author_user: user, author_name: 'Ana', parts: [], created_at: '2001-03-15T10:00:00Z' },
          { thread_id: thread, org_id: org, author_kind: 'agent', author_agent: agent, author_name: 'Dirección', parts: [], created_at: '2001-03-15T10:01:00Z' },
          // 00:30 in Madrid on the 16th: the next day.
          { thread_id: thread, org_id: org, author_kind: 'person', author_user: user, author_name: 'Ana', parts: [], created_at: '2001-03-15T23:30:00Z' },
        ]),
      () =>
        admin.from('decisions').insert(
          [
            { record_id: 'a', created_on: '2001-03-11', answer: 'ok', answered_by_name: 'Ana', answered_at: '2001-03-15T10:00:00Z' },
            { record_id: 'b', created_on: '2001-03-15', answer: 'no', answered_by_name: 'Ana', answered_at: '2001-03-16T10:00:00Z' },
            { record_id: 'c', created_on: '2001-03-10', answer: null, answered_by_name: null, answered_at: null },
          ].map((d) => ({ org_id: org, source_path: `por-decidir/${d.record_id}.yaml`, area: 'x', kind: 'x', question: '¿?', context: 'secreto', proposed_by: 'x', ...d })),
        ),
      () =>
        admin.from('product_events').insert([
          { org_id: org, actor: '0123456789abcdef', name: 'widgets_viewed', attrs: { place: 'phone' }, at: '2001-03-16T11:00:00Z' },
          { org_id: org, actor: '0123456789abcdef', name: 'widgets_viewed', attrs: { place: 'phone' }, at: '2001-03-16T12:00:00Z' },
          { org_id: org, actor: '0123456789abcdef', name: 'widget_answered', attrs: { answer: 'add' }, at: '2001-03-16T12:00:00Z' },
        ]),
      () => admin.from('product_events').insert({ org_id: org, actor: '0123456789abcdef', name: 'screen_viewed', attrs: { screen: 'decisiones' }, at: '2001-03-15T11:00:00Z' }),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
    actor = '0123456789abcdef';
  });

  afterAll(async () => {
    await admin.from('usage_exports').delete().lte('day', '2001-12-31');
    await admin.from('organizations').delete().eq('id', org);
    if (user) await admin.auth.admin.deleteUser(user);
  });

  const mine = (counts: UsageCount[]) => Object.fromEntries(counts.filter((c) => c.org_id === org).map((c) => [c.metric, c.value]));

  it('counts what the organisation did that Madrid day, never what was written', async () => {
    const day = await supabaseUsageStore(admin).day('2001-03-15');
    expect(mine(day.counts)).toEqual({
      members: 1,
      agents: 1,
      threads_created: 1,
      messages_person: 2,
      messages_agent: 1,
      people_writing: 1,
      people_visiting: 1,
      visits_decisiones: 1,
      decisions_created: 1,
      decisions_answered: 1,
      // The one opened that day and the one nobody answered; the third was answered four days after it was opened.
      decisions_waiting: 2,
      decision_wait_days_median: 4,
    });
    expect(day.counts.find((c) => c.org_id === org)).toMatchObject({ org_name: 'Acme', org_kind: 'company' });
    expect(JSON.stringify(day)).not.toContain('secreto');
  });

  it('gives the day its events, the person as their pseudonym', async () => {
    const day = await supabaseUsageStore(admin).day('2001-03-15');
    const events = day.events.filter((e) => e.org_id === org);
    expect(events).toEqual([expect.objectContaining({ org_name: 'Acme', actor, name: 'screen_viewed', attrs: { screen: 'decisiones' } })]);
  });

  it('puts what came after Madrid midnight on the next day', async () => {
    const next = mine((await supabaseUsageStore(admin).day('2001-03-16')).counts);
    expect(next.messages_person).toBe(1);
    expect(next.visits_decisiones).toBeUndefined();
    expect(next).toMatchObject({ decisions_waiting: 1, decision_wait_days_median: 1, widgets_viewed_phone: 2, widget_answered_add: 1 });
  });

  it('remembers the last day exported, and prunes old events', async () => {
    const store = supabaseUsageStore(admin);
    await store.markExported('2001-03-15');
    expect(await store.lastExported()).not.toBeNull();
    expect(await store.firstDay()).not.toBeNull();
    expect(await store.pruneEvents(new Date('2001-03-17T00:00:00Z'))).toBeGreaterThanOrEqual(1);
    const { data } = await admin.from('product_events').select('id').eq('org_id', org);
    expect(data).toEqual([]);
  });
});
