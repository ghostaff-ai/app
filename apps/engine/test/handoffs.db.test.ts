// A hand-off against a real Postgres (handoffs.ts, 20261220100001_browser_handoffs.sql), skipped unless one is given;
// CI's database lane gives one (`pnpm test:db`). It makes its own organisation, agent, run and person, and removes them.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseHandoffStore } from '../src/handoffs';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

/** A zone where it is noon now, so the person is never in their night whenever this runs. */
const noonZone = () => {
  const offset = ((12 - new Date().getUTCHours() + 36) % 24) - 12;
  return offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
};

describe.skipIf(!url || !key)('a hand-off, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const run = randomUUID();
  const email = `handoffs-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  const must = async (step: PromiseLike<{ error: unknown }>) => {
    const { error } = await step;
    if (error) throw error;
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    await must(admin.from('organizations').insert({ id: orgId, slug: `ho-${orgId.slice(0, 8)}`, name: 'Handoffs' }));
    await must(admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }));
    await must(admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Empleo', ghost: 'base', department: 'direccion', browser: true }));
    await must(admin.from('agent_runs').insert({ id: run, org_id: orgId, agent_id: agentId, origin: 'person', state: 'running', requested_by: userId }));
    await must(admin.from('device_tokens').insert({ token: `token-${orgId}`, user_id: userId, platform: 'android', bundle_id: 'ai.ghostaff', time_zone: noonZone() }));
    const signer = createClient(url!, key!, { auth: { persistSession: false } });
    const session = await signer.auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    person = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('opens with the card and the push, goes live when the person joins, and ends when closed', async () => {
    let posted = 0;
    const store = supabaseHandoffStore(admin, () => void (posted += 1));
    const opened = await store.open(run, 'Inicia sesión', 'Hasta ver el panel');
    if ('refused' in opened) throw new Error(`refused: ${opened.refused}`);
    expect(posted).toBe(1);

    const { data: msgs } = await admin.from('messages').select('author_agent, ping').eq('org_id', orgId);
    expect(msgs).toEqual([{ author_agent: agentId, ping: 'informa' }]);
    const { data: pushes } = await admin.from('push_outbox').select('user_id, body, data').eq('org_id', orgId);
    expect(pushes).toEqual([{ user_id: userId, body: 'Te necesita', data: expect.objectContaining({ route: `/navegador/${opened.id}` }) }]);

    expect(await store.open(run, 'Otra', null)).toEqual({ refused: 'one_open' });
    expect(posted).toBe(1);

    expect(await store.poll(opened.id, run, false)).toEqual({ status: 'waiting', reason: null });
    await must(person.rpc('join_browser_handoff', { target: opened.id }));
    expect(await store.poll(opened.id, run, true)).toEqual({ status: 'live', reason: null });

    await store.close(opened.id, run);
    expect(await store.poll(opened.id, run, false)).toEqual({ status: 'expired', reason: null });
    await expect(store.close(opened.id, randomUUID())).rejects.toMatchObject({ code: 'P0002' });
  });

  it('the tick closes a hand-off whose run stopped polling', async () => {
    const store = supabaseHandoffStore(admin);
    const opened = await store.open(run, 'Otra vez', null);
    if ('refused' in opened) throw new Error(`refused: ${opened.refused}`);
    expect(await store.expire()).toBe(0);

    await must(admin.from('browser_handoffs').update({ runner_seen_at: new Date(Date.now() - 2 * 60_000).toISOString() }).eq('id', opened.id));
    expect(await store.expire()).toBe(1);
    expect(await store.poll(opened.id, run, false)).toEqual({ status: 'expired', reason: null });
  });
});
