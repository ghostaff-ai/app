// settings_agent_reports_to putting an agent under another, run as the owner who approved it, against a real
// Postgres; skipped unless one is given (CI's database lane, `pnpm test:db`). What the tool stores is the row: the
// boss set, the person taken away, since started. It makes its own organisation, agents and owner, and removes them.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asPersonFactory, settingsTools } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the main agent putting an agent under another, on Postgres', () => {
  let admin: SupabaseClient;
  let owner: SupabaseClient;
  const orgId = randomUUID();
  const main = randomUUID();
  const correo = randomUUID();
  let ana = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const email = `ana-${orgId}@example.test`;
    const password = `pw-${randomUUID()}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    ana = u.data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `rt-${orgId.slice(0, 8)}`, name: 'Panadería' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: ana, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert([
        { id: main, org_id: orgId, name: 'Dirección', ghost: 'base', department: 'direccion', is_main: true, reports_to: ana },
        { id: correo, org_id: orgId, name: 'Correo', ghost: 'base', department: 'direccion', is_main: false, reports_to: ana },
      ]),
    ]) {
      if (r.error) throw r.error;
    }
    const session = await createClient(url!, key!, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    owner = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    const { error } = await admin.from('organizations').delete().eq('id', orgId);
    if (error) throw error;
    if (ana) await admin.auth.admin.deleteUser(ana);
  });

  it('stores the boss, takes the person away and starts since', async () => {
    const before = Date.now();
    const tools = settingsTools({ client: owner, orgId, agentId: main, userId: ana });
    const done = await tools.run('settings_agent_reports_to', { agent_id: correo, boss_agent_id: main });
    expect(done.isError).toBe(false);
    const { data, error } = await admin.from('agents').select('reports_to, reports_to_agent, reports_to_agent_since').eq('id', correo).single();
    if (error) throw error;
    expect(data).toMatchObject({ reports_to: null, reports_to_agent: main });
    expect(new Date(data.reports_to_agent_since as string).getTime()).toBeGreaterThanOrEqual(before - 5_000);
  });

  it('refuses the main agent as a helper, and leaves it under its person', async () => {
    const tools = settingsTools({ client: owner, orgId, agentId: main, userId: ana });
    await expect(tools.describe!('settings_agent_reports_to', { agent_id: main, boss_agent_id: correo })).rejects.toThrow(/principal/);
    const { data } = await admin.from('agents').select('reports_to, reports_to_agent').eq('id', main).single();
    expect(data).toMatchObject({ reports_to: ana, reports_to_agent: null });
  });
});
