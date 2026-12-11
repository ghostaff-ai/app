// The banks' store and the notices' outbox against a real Postgres, skipped unless one is given; CI's database lane
// gives one. An organisation may have several banks, one row each, keyed by the bank's name (migration
// 20261211000000_bank_connections.sql); a notice is one per person and key (20261211100000_push_notices.sql).
// Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// It makes its own organisations and people, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseBankStore, warnExpiringBanks } from '../src/banks';
import { supabaseNoticeOutbox } from '../src/notify';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the banks’ store and the notices, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const otherOrg = randomUUID();
  let owner = '';
  let member = '';
  const at = new Date().toISOString();
  const cuenta = { label: 'cuenta EUR ···5678', currency: 'EUR', ibanLast4: '5678', kind: 'current' as const };
  const hucha = { label: 'hucha EUR 1', currency: 'EUR', ibanLast4: null, kind: 'savings' as const };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const person = async (who: string) => {
      const { data, error } = await admin.auth.admin.createUser({ email: `${who}-${orgId}@example.test`, email_confirm: true });
      if (error) throw error;
      return data.user.id;
    };
    owner = await person('owner');
    member = await person('member');
    const orgs = await admin.from('organizations').insert([
      { id: orgId, slug: `b-${orgId.slice(0, 8)}`, name: 'Jaime', preview_connectors: ['banco'] },
      { id: otherOrg, slug: `c-${otherOrg.slice(0, 8)}`, name: 'Otra', preview_connectors: [] },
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
    for (const u of [owner, member]) if (u) await admin.auth.admin.deleteUser(u);
  });

  it('keeps one row per bank, several per organisation, with a status each', async () => {
    const store = supabaseBankStore(admin);
    expect(await store.inPreview(orgId)).toBe(true);
    expect(await store.inPreview(otherOrg)).toBe(false);
    expect(await store.owners(orgId)).toEqual([owner]);

    const save = (name: string, validUntil: string, when = at) =>
      store.saveBank({ orgId, name, validUntil, accounts: [cuenta, hucha], connectedBy: owner, connectedByName: 'Ana', at: when });
    const caixa = await save('CaixaBank', '2027-06-09T10:00:00.000Z');
    const revolut = await save('Revolut', '2027-06-01T10:00:00.000Z');
    expect(caixa).not.toBe(revolut);

    const raw = await admin.from('connections').select('method, settings').eq('id', caixa).single();
    expect(raw.data).toEqual({ method: 'psd2', settings: { validUntil: '2027-06-09T10:00:00.000Z', accounts: [cuenta, hucha] } });

    const before = (await store.banks(orgId))[0]!;
    await store.setBankStatus(orgId, caixa, before.version, 'failing');
    expect(await store.banks(orgId)).toEqual([
      { id: caixa, name: 'CaixaBank', status: 'failing', version: expect.any(String), validUntil: '2027-06-09T10:00:00.000Z', accounts: [cuenta, hucha], connectedBy: owner },
      { id: revolut, name: 'Revolut', status: 'ok', version: expect.any(String), validUntil: '2027-06-01T10:00:00.000Z', accounts: [cuenta, hucha], connectedBy: owner },
    ]);

    // Renewing it is the same row, back to ok with its new consent; the name's case does not make a second one.
    const later = new Date(Date.parse(at) + 60_000).toISOString();
    expect(await store.saveBank({ orgId, name: 'caixabank', validUntil: '2027-12-01T10:00:00.000Z', accounts: [cuenta], connectedBy: owner, connectedByName: 'Ana', at: later })).toBe(caixa);
    expect((await store.banks(orgId))[0]).toMatchObject({ id: caixa, status: 'ok', validUntil: '2027-12-01T10:00:00.000Z', accounts: [cuenta] });
    // A read with the old session fails late: the bank renewed since stays ok.
    await store.setBankStatus(orgId, caixa, before.version, 'failing');
    expect((await store.banks(orgId))[0]?.status).toBe('ok');
    // Another organisation's id never touches it.
    await store.removeBank(otherOrg, caixa);
    expect(await store.banks(orgId)).toHaveLength(2);

    await store.removeBank(orgId, revolut);
    expect((await store.banks(orgId)).map((b) => b.id)).toEqual([caixa]);
  });

  it('finds the working banks whose consent ends before a date, across organisations', async () => {
    const store = supabaseBankStore(admin);
    const soon = await store.saveBank({ orgId, name: 'imagin', validUntil: '2027-03-12T10:00:00.000Z', accounts: [cuenta], connectedBy: owner, connectedByName: 'Ana', at });
    const mine = (rows: { id: string }[]) => rows.filter((r) => [soon].includes(r.id));
    expect(mine(await store.expiring('2027-03-13T00:00:00.000Z'))).toEqual([
      { id: soon, orgId, orgName: 'Jaime', bank: 'imagin', validUntil: '2027-03-12T10:00:00.000Z', version: expect.any(String), connectedBy: owner },
    ]);
    expect(mine(await store.expiring('2027-03-12T00:00:00.000Z'))).toEqual([]);
    const v = (await store.banks(orgId)).find((b) => b.id === soon)!.version;
    await store.setBankStatus(orgId, soon, v, 'failing');
    expect(mine(await store.expiring('2027-03-13T00:00:00.000Z'))).toEqual([]);
    await store.removeBank(orgId, soon);
  });

  it('tells whoever connected a bank once per expiry, through the outbox', async () => {
    const store = supabaseBankStore(admin);
    const id = await store.saveBank({ orgId, name: 'MyInvestor Banco', validUntil: '2027-03-12T10:00:00.000Z', accounts: [cuenta], connectedBy: owner, connectedByName: 'Ana', at });
    const notices = supabaseNoticeOutbox(admin);
    // Only this bank: a stand-in store over the real one, so other test rows never warn.
    const only = { ...store, expiring: async (before: string) => (await store.expiring(before)).filter((b) => b.id === id) };
    const day = new Date('2027-03-06T10:00:00Z');
    expect(await warnExpiringBanks({ store: only, notices }, day)).toEqual({ warned: 1, expired: 0 });
    expect(await warnExpiringBanks({ store: only, notices }, new Date(day.getTime() + 60_000))).toEqual({ warned: 0, expired: 0 });
    const rows = await admin.from('push_outbox').select('user_id, kind, title, body, data, collapse_id').eq('org_id', orgId);
    expect(rows.data).toEqual([
      {
        user_id: owner,
        kind: 'notice',
        title: 'Jaime',
        body: 'Tu permiso con MyInvestor Banco caduca el 12 de marzo. Renuévalo para que tus agentes sigan viendo tus movimientos.',
        data: { kind: 'notice', orgId, route: '/empresa/conexiones/banco' },
        collapse_id: `bank-expiry:${id}:2027-03-12`,
      },
    ]);
    // A member is never told: the outbox refuses anyone outside, and the engine asks only for owners.
    expect(await notices.queueNotice({ userId: randomUUID(), orgId, title: 't', body: 'b', route: '/', key: 'x' })).toBe(false);
    await store.removeBank(orgId, id);
  });

  it('refuses PSD2 for anything but a bank', async () => {
    const row = { org_id: orgId, kind: 'account', hint: 'Otro', settings: {}, connected_by: owner, connected_by_name: 'Ana' };
    expect((await admin.from('connections').insert({ ...row, provider: 'notion', method: 'psd2' })).error?.message).toMatch(/connections_psd2_check/);
    expect((await admin.from('connections').insert({ ...row, provider: 'banco', method: 'oauth' })).error?.message).toMatch(/connections_psd2_check/);
  });
});
