// MyInvestor's store against a real Postgres, skipped unless one is given; CI's database lane gives one. One row per
// organisation (`method` `mail`, migration 20261211000000_bank_connections.sql) naming the mailbox its mails are read
// from, and nothing secret. Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// It makes its own organisations and people, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseMailSourceStore } from '../src/myInvestorTools';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('MyInvestor’s store, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const otherOrg = randomUUID();
  let owner = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `owner-${orgId}@example.test`, email_confirm: true });
    if (error) throw error;
    owner = data.user.id;
    const orgs = await admin.from('organizations').insert([
      { id: orgId, slug: `mi-${orgId.slice(0, 8)}`, name: 'Jaime', preview_connectors: ['myinvestor'] },
      { id: otherOrg, slug: `mo-${otherOrg.slice(0, 8)}`, name: 'Otra', preview_connectors: ['banco'] },
    ]);
    if (orgs.error) throw orgs.error;
    const m = await admin.from('memberships').insert({ org_id: orgId, user_id: owner, role: 'owner', display_name: 'Ana' });
    if (m.error) throw m.error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().in('id', [orgId, otherOrg]);
    if (owner) await admin.auth.admin.deleteUser(owner);
  });

  it('keeps one row per organisation, pointed at the mailbox picked last, and removes it', async () => {
    const store = supabaseMailSourceStore(admin);
    expect(await store.inPreview(orgId)).toBe(true);
    expect(await store.inPreview(otherOrg)).toBe(false);
    expect(await store.membership(orgId, owner)).toEqual({ role: 'owner', displayName: 'Ana' });
    expect(await store.source(orgId)).toBeNull();

    const first = '2026-12-11T10:00:00.000Z';
    const id = await store.saveSource({ orgId, provider: 'myinvestor', mailboxId: 'mailbox-1', connectedBy: owner, connectedByName: 'Ana', at: first });
    const row = await admin.from('connections').select('kind, provider, method, hint, settings, status, connected_by, connected_by_name').eq('id', id).single();
    expect(row.data).toEqual({ kind: 'account', provider: 'myinvestor', method: 'mail', hint: 'MyInvestor', settings: { mailboxId: 'mailbox-1' }, status: 'ok', connected_by: owner, connected_by_name: 'Ana' });
    expect(await store.source(orgId)).toEqual({ id, mailboxId: 'mailbox-1', status: 'ok', version: expect.stringMatching(/^2026-12-11T10:00:00/) });

    // Connected again: the same row, at the new mailbox, with a new version so nothing read before is used.
    await admin.from('connections').update({ status: 'failing' }).eq('id', id);
    const again = await store.saveSource({ orgId, provider: 'myinvestor', mailboxId: 'mailbox-2', connectedBy: owner, connectedByName: 'Ana', at: '2026-12-11T11:00:00.000Z' });
    expect(again).toBe(id);
    expect(await store.source(orgId)).toEqual({ id, mailboxId: 'mailbox-2', status: 'ok', version: expect.stringMatching(/^2026-12-11T11:00:00/) });
    expect(await store.source(otherOrg)).toBeNull();

    await store.removeSource(otherOrg);
    expect(await store.source(orgId)).not.toBeNull();
    await store.removeSource(orgId);
    expect(await store.source(orgId)).toBeNull();
  });
});
