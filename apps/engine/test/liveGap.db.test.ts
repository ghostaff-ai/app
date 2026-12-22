// The app's live subscriptions against a real Realtime, skipped unless one is given; CI's database lane gives
// one (`pnpm test:db` against the local Supabase). Realtime says SUBSCRIBED when the channel is joined, before
// the database feeds it, and never sends what changed in between: a change made right then has to reach the
// screen anyway, live or by reading again. The gap is 2 to 3 s on a Realtime nobody has used for a while and a
// few ms on a warm one, so to see this fail without the fix, restart supabase_realtime_ghostaff first. It makes its own organisation and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { getAgentDraft, subscribeToAgentDraft } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signIn } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('a live subscription, on Realtime', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const email = `live-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `li-${orgId.slice(0, 8)}`, name: 'En vivo' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ org_id: orgId, name: 'Dirección', ghost: 'secretaria', department: 'direccion', is_main: true, member_default: 'talk' }),
    ]) {
      if (r.error) throw r.error;
    }
    person = createClient(url!, key!, { auth: { persistSession: false } });
    const session = await signIn(admin, person, email);
    if (session.error) throw session.error;
  });

  afterAll(async () => {
    await person?.removeAllChannels();
    await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('shows a change made the moment it says it is live', async () => {
    const { data, error } = await person.rpc('create_agent_draft', { target_org: orgId, body: 'Alguien que lea las facturas' }).single<{ id: string }>();
    if (error) throw error;
    let shown: string | null | undefined;
    let wrote = false;
    const stop = subscribeToAgentDraft(
      person,
      data.id,
      (d) => (shown = d.name),
      () => {
        // The first time, the screen has read and then the change comes; later times, the screen reads again.
        if (wrote) return void getAgentDraft(person, data.id).then((d) => (shown = d?.name));
        wrote = true;
        void admin.from('agent_drafts').update({ name: 'Facturas' }).eq('id', data.id).then();
      },
    );
    try {
      await vi.waitFor(() => expect(shown).toBe('Facturas'), { timeout: 20_000, interval: 100 });
    } finally {
      stop();
    }
  }, 30_000);
});
