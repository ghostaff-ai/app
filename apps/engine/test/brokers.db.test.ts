// Trade Republic's store (brokers.ts) against a real Postgres, skipped unless one is given; CI's database lane gives
// one. One row per organisation (`method` `login`, migration 20261211000000_bank_connections.sql), nothing secret in
// it; the logins in progress in connection_attempts (20261211200000_login_attempts.sql), one per organisation. Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// It makes its own organisations and people, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAccountStore } from '../src/accounts';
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

  it('keeps one login in progress per organisation, held by one check at a time, taken once', async () => {
    const store = supabaseBrokerStore(admin);
    const id = (c: string) => c.repeat(43);
    const at = '2026-12-11T10:00:00.000Z';
    expect(await store.startPending({ id: id('a'), orgId, userId: owner, at })).toEqual([]);
    expect(await store.pending(id('a'))).toEqual({ id: id('a'), orgId, userId: owner, createdAt: at });
    const row = await admin.from('connection_attempts').select('provider, return_to, checking_until').eq('state', id('a')).single();
    expect(row.data).toEqual({ provider: 'traderepublic', return_to: '/empresa/conexiones/traderepublic', checking_until: null });

    // A new start replaces it, and says which it replaced; two at once leave one.
    expect(await store.startPending({ id: id('b'), orgId, userId: member, at })).toEqual([id('a')]);
    expect(await store.pending(id('a'))).toBeNull();
    const both = await Promise.all([store.startPending({ id: id('c'), orgId, userId: owner, at }), store.startPending({ id: id('d'), orgId, userId: owner, at })]);
    expect(both.flat()).toContain(id('b'));
    const left = await admin.from('connection_attempts').select('state').eq('org_id', orgId).eq('provider', 'traderepublic');
    expect(left.data).toHaveLength(1);
    const current = left.data![0]!.state as string;

    // One check at a time; a hold runs out at its time; released, it can be held again.
    const t0 = '2026-12-11T10:01:00.000Z';
    expect(await store.holdPending(current, t0, '2026-12-11T10:01:45.000Z')).toBe(true);
    expect(await store.holdPending(current, '2026-12-11T10:01:10.000Z', '2026-12-11T10:01:55.000Z')).toBe(false);
    expect(await store.holdPending(current, '2026-12-11T10:01:46.000Z', '2026-12-11T10:02:31.000Z')).toBe(true);
    await store.releasePending(current);
    expect(await store.holdPending(current, t0, '2026-12-11T10:01:45.000Z')).toBe(true);
    expect(await store.holdPending(id('z'), t0, '2026-12-11T10:01:45.000Z')).toBe(false);

    // Taken once.
    expect(await store.takePending(current)).toBe(true);
    expect(await store.takePending(current)).toBe(false);
    expect(await store.pending(current)).toBeNull();

    // Dropped with the organisation's disconnect; the stale ones of every organisation for the tick.
    await store.startPending({ id: id('e'), orgId, userId: owner, at: '2026-12-11T09:00:00.000Z' });
    await store.startPending({ id: id('f'), orgId: otherOrg, userId: owner, at: '2026-12-11T10:00:00.000Z' });
    const stale = await store.stalePendings('2026-12-11T09:30:00.000Z');
    expect(stale).toContainEqual({ id: id('e'), orgId });
    expect(stale).not.toContainEqual({ id: id('f'), orgId: otherOrg });
    expect(await store.dropPendings(orgId)).toEqual([id('e')]);
    expect(await store.pending(id('f'))).not.toBeNull();
    // An OAuth sign-in's sweep leaves a login alone: its secret half is only removed by its own sweep.
    await admin.from('connection_attempts').update({ created_at: '2026-01-01T00:00:00Z' }).eq('state', id('f'));
    await supabaseAccountStore(admin).createAttempt({ state: id('g'), orgId: otherOrg, userId: owner, provider: 'google', codeVerifier: id('v'), returnTo: 'ghostaff://conexiones' });
    expect(await store.pending(id('f'))).not.toBeNull();
    expect(await store.dropPendings(otherOrg)).toEqual([id('f')]);
    await admin.from('connection_attempts').delete().eq('state', id('g'));
  });

  it('a login in progress is not an OAuth sign-in: finding or taking its state as one leaves it whole', async () => {
    const store = supabaseBrokerStore(admin);
    const accounts = supabaseAccountStore(admin);
    const login = 'h'.repeat(43);
    await store.startPending({ id: login, orgId, userId: owner, at: new Date().toISOString() });
    // finishAccountConnect, finishBankConnect and the callback's error branch read it as an OAuth attempt.
    expect(await accounts.findAttempt(login)).toBeNull();
    expect(await accounts.takeAttempt(login, 'banco')).toBeNull();
    expect(await accounts.takeAttempt(login, 'traderepublic')).toBeNull();
    expect(await store.pending(login)).not.toBeNull();
    // An OAuth attempt still is one.
    const oauth = 'i'.repeat(43);
    await accounts.createAttempt({ state: oauth, orgId, userId: owner, provider: 'banco', codeVerifier: 'v'.repeat(43), returnTo: 'ghostaff://conexiones' });
    expect((await accounts.findAttempt(oauth))?.provider).toBe('banco');
    expect(await accounts.takeAttempt(oauth, 'google')).toBeNull();
    expect((await accounts.takeAttempt(oauth, 'banco'))?.provider).toBe('banco');
    expect(await accounts.takeAttempt(oauth, 'banco')).toBeNull();
    expect(await store.dropPendings(orgId)).toEqual([login]);
  });
});
