// An event from outside against a real Postgres (outsideEvents.ts, 20261215100000_outside_events.sql), skipped unless
// one is given; CI's database lane gives one (`pnpm test:db`). It makes its own organisation, agent and person, and
// removes them after.

import { randomUUID } from 'node:crypto';
import { createAnswerKey } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAnswersStore } from '../src/answers';
import { queueOutsideEvent, supabaseEventWakeStore, supabaseOutsideEventsStore } from '../src/outsideEvents';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('an event from outside, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const email = `events-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `ev-${orgId.slice(0, 8)}`, name: 'Sucesos' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Comunidad', ghost: 'base', department: 'producto', slug: 'comunidad', runner: 'ghostaff', task: 'Mira las denuncias.', model: 'claude-sonnet-4-5', tools: ['Read'], max_turns: 20 }),
    ]) {
      if (r.error) throw r.error;
    }
    const signer = createClient(url!, key!, { auth: { persistSession: false } });
    const session = await signer.auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    person = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('keeps an event once, gives it to one tick, and hands it to people when its run fails', async () => {
    const plain = await createAnswerKey(person, orgId, 'Órdago', [{ kind: 'wake', agentId }]);
    const deps = { store: supabaseOutsideEventsStore(admin, supabaseAnswersStore(admin)) };
    const send = (event: string) => queueOutsideEvent(deps, `Bearer ${plain}`, { agent: 'comunidad', event, text: 'Denuncia de una publicación.' });
    expect(await Promise.all([send('r1'), send('r1')])).toEqual(expect.arrayContaining([{ queued: true }, { queued: false }]));

    let pushed = 0;
    const store = supabaseEventWakeStore(admin, () => void (pushed += 1));
    const mine = async () => (await store.due(500)).filter((e) => e.agentId === agentId);
    const [waiting] = await mine();
    expect(waiting).toMatchObject({ agentId, sender: 'Órdago', text: 'Denuncia de una publicación.' });
    expect((await Promise.all([store.claim([waiting!.id]), store.claim([waiting!.id])])).flat()).toEqual([waiting!.id]);
    expect(await mine()).toEqual([]);
    await store.release([waiting!.id]);
    expect(await mine()).toHaveLength(1);
    await store.claim([waiting!.id]);

    const { data: run, error } = await admin
      .from('agent_runs')
      .insert({ org_id: orgId, agent_id: agentId, origin: 'event', state: 'done', nonce_hash: '1'.repeat(64), brief: 'x' })
      .select('id')
      .single();
    if (error) throw error;
    await store.given([waiting!.id], run.id as string);
    expect(await store.runsSince(agentId, new Date(Date.now() - 3_600_000))).toBe(1);
    expect(await store.runsSince(agentId, new Date(Date.now() + 3_600_000))).toBe(0);

    const messages = async () => (await admin.from('messages').select('ping, parts').eq('org_id', orgId)).data;
    await store.handOver();
    expect(await messages()).toEqual([]);
    const failed = await admin.from('agent_runs').update({ state: 'failed' }).eq('id', run.id);
    if (failed.error) throw failed.error;
    expect(await store.handOver()).toBeGreaterThanOrEqual(1);
    expect(pushed).toBeGreaterThanOrEqual(1);
    expect(await messages()).toEqual([
      { ping: 'te_necesita', parts: [{ type: 'text', text: 'Ha llegado esto y no he podido mirarlo. Te toca a ti:\n\nDe «Órdago»:\nDenuncia de una publicación.' }] },
    ]);
  });
});
