// The Google Cloud accounts' store against a real Postgres (cloudAccounts.ts, 20261217500000_agent_google_access.sql),
// skipped unless one is given; CI's database lane gives one (`pnpm test:db`). It makes its own organisation and agent.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountEmail, supabaseCloudAccountStore } from '../src/cloudAccounts';
import { supabaseRunnerStore } from '../src/jobsStore';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('Google Cloud accounts, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const org = { orgId, agentId: null };
  const own = { orgId, agentId };
  const account = (who: typeof org | typeof own, uniqueId: string) => ({ email: accountEmail(who, 'ghostaff-tenants-beta'), uniqueId });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `gc-${orgId.slice(0, 8)}`, name: 'Nubes' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Finanzas', ghost: 'base', department: 'finanzas', slug: 'finanzas', runner: 'ghostaff', task: 'Lleva las cuentas.', model: 'claude-sonnet-4-5', tools: ['Read'], max_turns: 20 }),
    ]) {
      if (r.error) throw r.error;
    }
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
  });

  it('keeps the organisation’s and the agent’s own apart, and storing one again changes nothing', async () => {
    const store = supabaseCloudAccountStore(admin);
    const shared = account(org, '10472900000001');
    await store.put(org, shared);
    expect(await store.get(own)).toBeNull();
    const mine = account(own, '10472900000002');
    await store.put(own, mine);
    await store.put(own, mine);
    expect(await store.get(own)).toEqual(mine);
    expect(await store.get(org)).toEqual(shared);
    // Asked for under another organisation, the agent's account is not found.
    expect(await store.get({ orgId: randomUUID(), agentId })).toBeNull();
  });

  it('a run’s agent carries what its row says', async () => {
    const store = supabaseRunnerStore(admin);
    expect((await store.runnerAgent(agentId))?.googleAccess).toBe('off');
    const { error } = await admin.from('agents').update({ google_access: 'own' }).eq('id', agentId);
    if (error) throw error;
    expect((await store.runnerAgent(agentId))?.googleAccess).toBe('own');
  });
});
