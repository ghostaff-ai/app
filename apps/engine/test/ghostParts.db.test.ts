// The parts a ghost can wear, against a real Postgres, skipped unless one is given; CI's database lane gives one
// (`pnpm test:db`). The app, the screen and settings_agent_appearance read APPEARANCE_PARTS; set_agent_appearance
// checks public.ghost_parts. One list in two places, so this fails when they differ (ghost-creator.md). Then an
// owner dresses an agent through the service the screen and the tool call, and the agent reads back dressed.

import { randomUUID } from 'node:crypto';
import { APPEARANCE_PARTS } from '@ghostaff/shared';
import { getAgent, setAgentAppearance } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the parts a ghost can wear, on Postgres', () => {
  let admin: SupabaseClient;
  let owner: SupabaseClient;
  let ownerId = '';
  const orgId = randomUUID();
  const agentId = randomUUID();

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `gp-${orgId.slice(0, 8)}`, name: 'Disfraces' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas' }),
    ]) {
      if (r.error) throw r.error;
    }
    const email = `owner-${orgId}@example.test`;
    const password = `pw-${randomUUID()}`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    ownerId = data.user.id;
    const m = await admin.from('memberships').insert({ org_id: orgId, user_id: ownerId, role: 'owner', display_name: 'Ana' });
    if (m.error) throw m.error;
    const session = await createClient(url!, key!, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    owner = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (ownerId) await admin.auth.admin.deleteUser(ownerId);
  });

  it('are the same in the database as in the app', async () => {
    const { data, error } = await admin.from('ghost_parts').select('part, slot');
    if (error) throw error;
    const byPart = (a: { part: string }, b: { part: string }) => (a.part < b.part ? -1 : 1);
    const app = Object.entries(APPEARANCE_PARTS).map(([part, p]) => ({ part, slot: p.slot }));
    expect([...(data ?? [])].sort(byPart)).toEqual(app.sort(byPart));
  });

  it('dress an agent through the service, and it reads back dressed; null puts its ghost back', async () => {
    expect((await getAgent(owner, agentId))?.appearance).toBeNull();
    await setAgentAppearance(owner, agentId, { parts: { head: 'beret', body: 'jacket' } });
    const stored = await admin.from('agents').select('appearance').eq('id', agentId).single();
    expect(stored.data?.appearance).toEqual({ parts: { head: 'beret', body: 'jacket' } });
    expect((await getAgent(owner, agentId))?.appearance).toEqual({ parts: { head: 'beret', body: 'jacket' } });
    await setAgentAppearance(owner, agentId, null);
    expect((await getAgent(owner, agentId))?.appearance).toBeNull();
  });
});
