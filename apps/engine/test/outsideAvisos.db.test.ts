// An aviso fired from outside against a real Postgres (outsideAvisos.ts, 20261214400000_outside_avisos.sql), skipped
// unless one is given; CI's database lane gives one (`pnpm test:db`). An owner makes the aviso and its key as in the
// app; the engine's store posts with it. It makes its own organisation, agent and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { createAgentAviso, createAnswerKey, revokeAnswerKey } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAnswersStore } from '../src/answers';
import { fireOutsideAviso, supabaseOutsideAvisosStore } from '../src/outsideAvisos';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('an aviso from outside, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const email = `avisos-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `av-${orgId.slice(0, 8)}`, name: 'Avisos' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Desarrollo', ghost: 'base', department: 'direccion', slug: 'desarrollo' }),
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

  it('posts an event once in the agent\'s chat, and nothing with a revoked key', async () => {
    await createAgentAviso(person, { agentId, key: 'fallo-grave', label: 'Fallo grave' });
    const plain = await createAnswerKey(person, orgId, 'Monitorización', [{ kind: 'aviso', agentId, aviso: 'fallo-grave' }]);
    let drained = 0;
    const deps = { store: supabaseOutsideAvisosStore(admin, supabaseAnswersStore(admin), () => void (drained += 1)) };
    const send = (event: string, quiet = false) =>
      fireOutsideAviso(deps, `Bearer ${plain}`, { agent: 'desarrollo', aviso: 'fallo-grave', event, text: 'La app se cierra sola.', quiet });

    expect(await Promise.all([send('crash-1'), send('crash-1')])).toEqual(expect.arrayContaining([{ posted: true }, { posted: false }]));
    expect(await send('crash-1-over', true)).toEqual({ posted: true });
    expect(drained).toBe(2);

    const { data, error } = await admin.from('messages').select('author_agent, ping, parts').eq('org_id', orgId).order('created_at');
    if (error) throw error;
    expect(data).toEqual([
      { author_agent: agentId, ping: 'aviso', parts: [{ type: 'text', text: 'Aviso automático de «Monitorización»\n\nLa app se cierra sola.' }] },
      { author_agent: agentId, ping: 'informa', parts: [{ type: 'text', text: 'Aviso automático de «Monitorización»\n\nLa app se cierra sola.' }] },
    ]);

    const { data: keys } = await admin.from('answer_keys').select('id, last_used_at').eq('org_id', orgId);
    expect(keys?.[0]?.last_used_at).not.toBeNull();
    await revokeAnswerKey(person, keys![0]!.id as string);
    await expect(send('crash-2')).rejects.toMatchObject({ status: 401 });
  });
});
