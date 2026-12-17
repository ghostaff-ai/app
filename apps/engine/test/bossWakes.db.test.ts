// What helpers ask that the tick brings to their boss (bossWakes.ts, agents-under-agents.md), on Postgres: only a
// helper's own «te necesita» in its own chat, said since it was put under its boss, claimed once. Skipped unless a
// Postgres is given; CI's database lane gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseBossWakeStore } from '../src/bossWakes';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('helpers\' asks to bring to their boss, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const boss = randomUUID();
  const helper = randomUUID();
  const thread = randomUUID();
  let ana = '';
  const ids = { due: randomUUID(), before: randomUUID(), informa: randomUUID(), byBoss: randomUUID(), second: randomUUID(), third: randomUUID() };
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const at = (minutes: number) => new Date(since.getTime() + minutes * 60 * 1000).toISOString();
  const said = (id: string, extra: Record<string, unknown>) => ({
    id,
    thread_id: thread,
    org_id: org,
    author_kind: 'agent',
    author_agent: helper,
    author_name: 'Correo',
    parts: [{ type: 'text', text: 'Ha llegado una carta de Hacienda: ¿la contesto?' }],
    state: 'done',
    ping: 'te_necesita',
    ...extra,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    ana = u.data.user.id;
    const steps = [
      () => admin.from('organizations').insert({ id: org, slug: `o-${run}`, name: 'Acme', kind: 'company', created_by: ana }),
      () => admin.from('memberships').insert({ org_id: org, user_id: ana, role: 'owner', display_name: 'Ana' }),
      () => admin.from('agents').insert({ id: boss, org_id: org, name: 'Dirección', ghost: 'base', department: 'direccion', reports_to: ana }),
      () =>
        admin
          .from('agents')
          .insert({ id: helper, org_id: org, name: 'Correo', ghost: 'base', department: 'direccion', reports_to_agent: boss, reports_to_agent_since: since.toISOString() }),
      () => admin.from('threads').insert({ id: thread, org_id: org, agent_id: helper, title: 'Correo' }),
      () =>
        admin.from('messages').insert([
          said(ids.due, { created_at: at(10) }),
          // Before it was put under its boss: not its boss's.
          said(ids.before, { created_at: at(-10) }),
          // Only telling how it goes.
          said(ids.informa, { created_at: at(11), ping: 'informa' }),
          // The boss's own word in the helper's chat.
          said(ids.byBoss, { created_at: at(12), author_agent: boss, author_name: 'Dirección' }),
        ]),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    // The organisation goes with a boss and its helper in it: that once failed, and a cleanup that fails says so.
    const { error } = await admin.from('organizations').delete().eq('id', org);
    if (error) throw error;
    if (ana) await admin.auth.admin.deleteUser(ana);
  });

  const mine = async () => (await supabaseBossWakeStore(admin).due(500)).filter((a) => a.threadId === thread);

  it('finds only the helper\'s own «te necesita» since it has a boss, with the boss, the person at the top and its words', async () => {
    expect(await mine()).toEqual([
      {
        id: ids.due,
        threadId: thread,
        helperName: 'Correo',
        bossId: boss,
        person: ana,
        personName: 'Ana',
        said: 'Ha llegado una carta de Hacienda: ¿la contesto?',
        recentWakes: 0,
      },
    ]);
  });

  it('claims each once, and counts the wakes of the last day in that chat', async () => {
    const store = supabaseBossWakeStore(admin);
    expect(await store.claim([ids.due])).toEqual([ids.due]);
    expect(await store.claim([ids.due])).toEqual([]);
    const { data } = await admin.from('messages').select('boss_woken_at').eq('id', ids.due).single();
    expect(data?.boss_woken_at).toBeTruthy();
    const { error } = await admin.from('messages').insert(said(ids.second, { created_at: at(20) }));
    if (error) throw error;
    expect((await mine()).map((a) => [a.id, a.recentWakes])).toEqual([[ids.second, 1]]);
    const { data: claimed } = await admin.from('messages').select('boss_wake').eq('id', ids.due).single();
    expect(claimed?.boss_wake).toBe('boss');
  });

  it('hands an ask over with no boss turn: claimed once, told, and not counted as a wake', async () => {
    const store = supabaseBossWakeStore(admin);
    // Ana has no phone here: nobody is pushed, but the ask is claimed as hers.
    expect(await store.handOver(ids.second, 'person')).toBe(0);
    expect(await store.handOver(ids.second, 'owners')).toBeNull();
    const { data } = await admin.from('messages').select('boss_wake, boss_woken_at').eq('id', ids.second).single();
    expect(data?.boss_wake).toBe('person');
    expect(data?.boss_woken_at).toBeTruthy();
    const { error } = await admin.from('messages').insert(said(ids.third, { created_at: at(30) }));
    if (error) throw error;
    expect((await mine()).map((a) => [a.id, a.recentWakes])).toEqual([[ids.third, 1]]);
  });
});
