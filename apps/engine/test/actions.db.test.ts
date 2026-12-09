// «Deshacer» on a done settings card (agent-settings.md), on Postgres: the action store keeps how to put a
// change back, and marks it undone once. Skipped unless a Postgres is given; CI's database lane gives one (`pnpm test:db`).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseActionStore } from '../src/actions';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('undoing a settings change, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const agent = randomUUID();
  const thread = randomUUID();
  const message = randomUUID();
  let user = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    user = u.data.user.id;
    const steps = [
      () => admin.from('organizations').insert({ id: org, slug: `o-${run}`, name: 'Acme', kind: 'company', created_by: user }),
      () => admin.from('agents').insert({ id: agent, org_id: org, name: 'Dirección', ghost: 'secretaria', department: 'direccion' }),
      () => admin.from('threads').insert({ id: thread, org_id: org, agent_id: agent, title: 'Dirección' }),
      () => admin.from('messages').insert({ id: message, thread_id: thread, org_id: org, author_kind: 'agent', author_agent: agent, author_name: 'Dirección', parts: [] }),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', org);
    if (user) await admin.auth.admin.deleteUser(user);
  });

  async function action(status: string) {
    const id = randomUUID();
    const { error } = await admin.from('agent_actions').insert({
      id, org_id: org, thread_id: thread, message_id: message, agent_id: agent, tool: 'settings_ai_pick', input: { pick: 'most_left' }, label: 'Cambiar', status,
    });
    if (error) throw error;
    return id;
  }

  it('keeps how a done change is put back, and reads it with the action', async () => {
    const store = supabaseActionStore(admin);
    const id = await action('done');
    expect((await store.action(id))?.undo).toBeNull();
    await store.keepUndo(id, { input: { pick: 'order' }, after: { pick: 'most_left' } });
    expect(await store.action(id)).toMatchObject({ undo: { input: { pick: 'order' }, after: { pick: 'most_left' } }, undoneBy: null });
  });

  it('marks it undone once, and an undo that did not run can be tried again', async () => {
    const store = supabaseActionStore(admin);
    const id = await action('done');
    expect(await store.claimUndo(id, user, 'Ana')).toBe(false);
    await store.keepUndo(id, { input: { pick: 'order' }, after: { pick: 'most_left' } });
    expect(await Promise.all([store.claimUndo(id, user, 'Ana'), store.claimUndo(id, user, 'Ana')])).toEqual(expect.arrayContaining([true, false]));
    expect((await store.action(id))?.undoneBy).toBe('Ana');
    await store.releaseUndo(id);
    expect((await store.action(id))?.undoneBy).toBeNull();
    expect(await store.claimUndo(id, user, 'Ana')).toBe(true);
  });

  it('keeps nothing on an action that is not done, and refuses an undo of the wrong shape', async () => {
    const store = supabaseActionStore(admin);
    const id = await action('failed');
    await store.keepUndo(id, { input: { pick: 'order' }, after: { pick: 'most_left' } });
    expect((await store.action(id))?.undo).toBeNull();
    expect(await store.claimUndo(id, user, 'Ana')).toBe(false);
    const bad = await admin.from('agent_actions').update({ undo: { input: 'x' } }).eq('id', id);
    expect(bad.error?.code).toBe('23514');
  });
});
