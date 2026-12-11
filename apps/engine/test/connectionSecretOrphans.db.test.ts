// The queue of bank and broker secrets (connectionSecretOrphans.ts, migration 20261211300000) against a real
// Postgres, skipped unless one is given; CI's database lane gives one. Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// It makes its own organisation, and removes it and what it queued after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseBrokerStore } from '../src/brokers';
import { supabaseConnectionSecretOrphans } from '../src/connectionSecretOrphans';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the queue of bank and broker secrets, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  let owner = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `owner-${orgId}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    owner = u.data.user!.id;
    const org = await admin.from('organizations').insert({ id: orgId, slug: `cs-${orgId.slice(0, 8)}`, name: 'Jaime', preview_connectors: ['traderepublic', 'banco'] });
    if (org.error) throw org.error;
    const m = await admin.from('memberships').insert({ org_id: orgId, user_id: owner, role: 'owner', display_name: 'Ana' });
    if (m.error) throw m.error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', orgId);
    await admin.from('connection_secret_orphans').delete().eq('org_id', orgId);
    if (owner) await admin.auth.admin.deleteUser(owner);
  });

  /** The due ones of this test's organisation (other tests' may be queued too). */
  const dueHere = async (before: Date) =>
    (await supabaseConnectionSecretOrphans(admin).due(1000, before)).filter((o) => o.orgId === orgId).map((o) => `${o.kind}:${o.key}`);
  const later = () => new Date(Date.now() + 60_000);

  it('queues a secret before it is written, forgets it once its row is there, and gives it back once the row went', async () => {
    const q = supabaseConnectionSecretOrphans(admin);
    const brokers = supabaseBrokerStore(admin);
    const pendingId = 'q'.repeat(43);
    await q.queue({ orgId, kind: 'login-pending', key: pendingId });
    await q.queue({ orgId, kind: 'bank', key: 'CaixaBank' });
    // Not due while a connect under way may still be writing it.
    expect(await dueHere(new Date(Date.now() - 60_000))).toEqual([]);
    // The bank's row never came: due. The login's row came: in use, so forgotten.
    await brokers.startPending({ id: pendingId, orgId, userId: owner, at: new Date().toISOString() });
    expect(await dueHere(later())).toEqual(['bank:CaixaBank']);
    const left = await admin.from('connection_secret_orphans').select('kind').eq('org_id', orgId);
    expect(left.data).toEqual([{ kind: 'bank' }]);

    // Its row taken (confirmed, expired, replaced): queued again by the database, and due.
    expect(await brokers.takePending(pendingId)).toBe(true);
    expect((await dueHere(later())).sort()).toEqual(['bank:CaixaBank', `login-pending:${pendingId}`]);

    // Postponed: to the back, not due for a while; queued again by the engine: its wait starts over.
    await q.postpone({ orgId, kind: 'bank', key: 'CaixaBank' });
    await admin.from('connection_secret_orphans').update({ queued_at: '2026-01-01T00:00:00Z' }).eq('org_id', orgId).eq('kind', 'login-pending');
    expect(await dueHere(new Date(Date.now() - 60_000))).toEqual([`login-pending:${pendingId}`]);
    await q.queue({ orgId, kind: 'login-pending', key: pendingId });
    expect(await dueHere(new Date(Date.now() - 60_000))).toEqual([]);

    // Forgotten once the vault no longer has it.
    await q.forget({ orgId, kind: 'bank', key: 'CaixaBank' });
    await q.forget({ orgId, kind: 'login-pending', key: pendingId });
    expect(await dueHere(later())).toEqual([]);
  });
});
