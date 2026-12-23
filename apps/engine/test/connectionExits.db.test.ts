// The accounts of whoever left an organisation (connectionExits.ts, migration 20261223600000) against a real Postgres,
// skipped unless one is given; CI's database lane gives one. Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// It makes its own organisation and people, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AccountDeps, supabaseAccountStore } from '../src/accounts';
import type { BankDeps } from '../src/banks';
import type { BrokerDeps } from '../src/brokers';
import { type ConnectionExitDeps, type ConnectionExits, endLeftConnections, supabaseConnectionExits } from '../src/connectionExits';
import { supabaseStore } from '../src/connections';
import { type MailboxDeps, supabaseMailboxStore } from '../src/mailboxes';
import type { MyInvestorDeps } from '../src/myInvestorTools';
import { accountSecretName, aiSecretName, mailboxSecretName, MemoryVault } from '../src/vault';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the accounts of whoever left, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const people: string[] = [];
  const vault = new MemoryVault();
  const revoke = vi.fn(async () => {});

  const connect = async (row: Record<string, unknown>) => {
    const { data, error } = await admin.from('connections').insert({ org_id: orgId, connected_by_name: 'Bea', for_agents: true, ...row }).select('id').single();
    if (error) throw error;
    return data.id as string;
  };
  const connected = async () => ((await admin.from('connections').select('id').eq('org_id', orgId)).data ?? []).map((r) => r.id as string).sort();

  /** The real queue, only this test's organisation's rows: other tests' may wait too. */
  const here = (): ConnectionExits => {
    const real = supabaseConnectionExits(admin);
    return { ...real, due: async (max) => (await real.due(1000)).filter((c) => c.orgId === orgId).slice(0, max) };
  };
  const deps = (): ConnectionExitDeps => ({
    exits: here(),
    connections: { store: supabaseStore(admin), vault },
    accounts: { accounts: supabaseAccountStore(admin), vault, providers: { google: { revoke } } } as unknown as AccountDeps,
    mailboxes: { store: supabaseMailboxStore(admin), vault } as unknown as MailboxDeps,
    banks: {} as BankDeps,
    brokers: {} as BrokerDeps,
    myInvestor: {} as MyInvestorDeps,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const who of ['ana', 'bea']) {
      const u = await admin.auth.admin.createUser({ email: `${who}-${orgId}@example.test`, email_confirm: true });
      if (u.error) throw u.error;
      people.push(u.data.user!.id);
    }
    const org = await admin.from('organizations').insert({ id: orgId, slug: `ce-${orgId.slice(0, 8)}`, name: 'Panadería' });
    if (org.error) throw org.error;
    const m = await admin.from('memberships').insert({ org_id: orgId, user_id: people[0], role: 'owner', display_name: 'Ana' });
    if (m.error) throw m.error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', orgId);
    for (const id of people) await admin.auth.admin.deleteUser(id);
  });

  it('revokes, empties the vault and deletes the row of each, and leaves everyone else’s', async () => {
    const [ana, bea] = people as [string, string];
    // Bea is not in the organisation, as when she is removed while she connects: the database queues each as it is saved.
    await connect({ kind: 'account', provider: 'google', method: 'oauth', hint: 'bea@example.test', connected_by: bea });
    const claude = await connect({ kind: 'ai', provider: 'anthropic', method: 'api_key', hint: '…1234', connected_by: bea });
    await connect({ kind: 'account', provider: 'correo', method: 'imap', hint: 'bea@example.test', connected_by: bea, settings: { host: 'mail.example.test', port: 993, user: 'bea@example.test', provider: 'other' } });
    const anas = await connect({ kind: 'ai', provider: 'openai', method: 'api_key', hint: '…5678', connected_by: ana });
    await vault.put(accountSecretName(orgId, 'google'), JSON.stringify({ refreshToken: 'r-1' }), {});
    await vault.put(aiSecretName(orgId, claude), 'k-1', {});
    await vault.put(aiSecretName(orgId, anas), 'k-2', {});
    await vault.put(mailboxSecretName(orgId, 'bea@example.test'), '{}', {});

    expect(await endLeftConnections(deps())).toBe(3);
    expect(revoke).toHaveBeenCalledWith('r-1');
    expect(await connected()).toEqual([anas]);
    expect([...vault.secrets.keys()]).toEqual([aiSecretName(orgId, anas)]);
    expect(await here().due(1)).toEqual([]);
  });

  it('keeps one that failed for a later tick, behind the rest, which still go', async () => {
    const bea = people[1]!;
    const google = await connect({ kind: 'account', provider: 'google', method: 'oauth', hint: 'bea@example.test', connected_by: bea });
    await connect({ kind: 'ai', provider: 'anthropic', method: 'api_key', hint: '…1234', connected_by: bea });
    const down = vi.spyOn(vault, 'remove').mockRejectedValueOnce(new Error('vault down'));
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});

    expect(await endLeftConnections(deps())).toBe(1);
    expect((await here().due(1)).map((c) => c.id)).toEqual([google]);
    down.mockRestore();
    expect(await endLeftConnections(deps())).toBe(1);
    expect(await here().due(1)).toEqual([]);
  });
});
