// Trade Republic's store (brokers.ts) against a real Postgres, skipped unless one is given; CI's database lane gives
// one. One row per organisation (`method` `login`, migration 20261211000000_bank_connections.sql), nothing secret in
// it. Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// It makes its own organisations and people, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseBrokerStore } from '../src/brokers';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('Trade Republic’s store, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const otherOrg = randomUUID();
  let owner = '';
  let member = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const users = await Promise.all(
      ['owner', 'member'].map((who) => admin.auth.admin.createUser({ email: `${who}-${orgId}@example.test`, email_confirm: true })),
    );
    for (const u of users) if (u.error) throw u.error;
    owner = users[0]!.data.user!.id;
    member = users[1]!.data.user!.id;
    const orgs = await admin.from('organizations').insert([
      { id: orgId, slug: `tr-${orgId.slice(0, 8)}`, name: 'Jaime', preview_connectors: ['traderepublic'] },
      { id: otherOrg, slug: `to-${otherOrg.slice(0, 8)}`, name: 'Otra', preview_connectors: ['banco'] },
    ]);
    if (orgs.error) throw orgs.error;
    const m = await admin.from('memberships').insert([
      { org_id: orgId, user_id: owner, role: 'owner', display_name: 'Ana' },
      { org_id: orgId, user_id: member, role: 'member', display_name: 'Bea' },
    ]);
    if (m.error) throw m.error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().in('id', [orgId, otherOrg]);
    for (const id of [owner, member]) if (id) await admin.auth.admin.deleteUser(id);
  });

  it('keeps one row per organisation, turns it failing only at its version, renews it and removes it', async () => {
    const store = supabaseBrokerStore(admin);
    expect(await store.inPreview(orgId)).toBe(true);
    expect(await store.inPreview(otherOrg)).toBe(false);
    expect(await store.membership(orgId, owner)).toEqual({ role: 'owner', displayName: 'Ana' });
    expect(await store.owners(orgId)).toEqual([owner]);
    expect(await store.broker(orgId)).toBeNull();

    const id = await store.saveBroker({ orgId, connectedBy: owner, connectedByName: 'Ana', at: '2026-12-11T10:00:00.000Z' });
    const row = await admin.from('connections').select('kind, provider, method, hint, settings, status, connected_by, connected_by_name').eq('id', id).single();
    expect(row.data).toEqual({ kind: 'account', provider: 'traderepublic', method: 'login', hint: 'Trade Republic', settings: {}, status: 'ok', connected_by: owner, connected_by_name: 'Ana' });
    const first = await store.broker(orgId);
    expect(first).toEqual({ id, status: 'ok', version: expect.stringMatching(/^2026-12-11T10:00:00/), connectedBy: owner, orgName: 'Jaime' });

    // A read with an older session never marks a renewed one failing.
    expect(await store.setBrokerStatus(orgId, id, '2026-12-10T10:00:00.000Z', 'failing')).toBe(false);
    expect((await store.broker(orgId))?.status).toBe('ok');
    expect(await store.setBrokerStatus(otherOrg, id, first!.version, 'failing')).toBe(false);
    expect(await store.setBrokerStatus(orgId, id, first!.version, 'failing')).toBe(true);
    expect((await store.broker(orgId))?.status).toBe('failing');

    // Approved again: the same row, back to ok, with a new version.
    const again = await store.saveBroker({ orgId, connectedBy: owner, connectedByName: 'Ana', at: '2026-12-12T10:00:00.000Z' });
    expect(again).toBe(id);
    expect(await store.broker(orgId)).toEqual({ id, status: 'ok', version: expect.stringMatching(/^2026-12-12T10:00:00/), connectedBy: owner, orgName: 'Jaime' });
    expect(await store.broker(otherOrg)).toBeNull();

    await store.removeBroker(otherOrg);
    expect(await store.broker(orgId)).not.toBeNull();
    await store.removeBroker(orgId);
    expect(await store.broker(orgId)).toBeNull();
  });
});
