// The mailboxes' store against a real Postgres, skipped unless one is given; CI's database lane gives one.
// An organisation may have several mailboxes, one row each, beside its one row per signed-in account
// (migration 20261201400000_mailboxes.sql). Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// It makes its own organisation and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseMailboxStore } from '../src/mailboxes';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the mailboxes’ store, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  let owner = '';
  const at = new Date().toISOString();
  const gmail = { host: 'imap.gmail.com', port: 993, user: 'ana@gmail.com', provider: 'gmail' as const };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `owner-${orgId}@example.test`, email_confirm: true });
    if (error) throw error;
    owner = data.user.id;
    const org = await admin.from('organizations').insert({ id: orgId, slug: `m-${orgId.slice(0, 8)}`, name: 'Correo' });
    if (org.error) throw org.error;
    const m = await admin.from('memberships').insert({ org_id: orgId, user_id: owner, role: 'owner', display_name: 'Ana' });
    if (m.error) throw m.error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', orgId);
    if (owner) await admin.auth.admin.deleteUser(owner);
  });

  it('keeps one row per address, several per organisation, with a status each', async () => {
    const store = supabaseMailboxStore(admin);
    const save = (address: string, settings = gmail) => store.saveMailbox({ orgId, address, settings, connectedBy: owner, connectedByName: 'Ana', at });
    const ana = await save('ana@gmail.com');
    const info = await save('info@tienda.es', { host: 'mail.privateemail.com', port: 993, user: 'info@tienda.es', provider: 'other' as never });
    expect(ana).not.toBe(info);

    // A signed-in account of the same organisation keeps its own one row beside them.
    const google = await admin.from('connections').insert({
      org_id: orgId, kind: 'account', provider: 'google', method: 'oauth', hint: 'ana@gmail.com', settings: { scopes: [] }, connected_by: owner, connected_by_name: 'Ana',
    });
    expect(google.error).toBeNull();

    const before = (await store.mailboxes(orgId))[0]!;
    await store.setMailboxStatus(orgId, ana, before.version, 'failing');
    expect(await store.mailboxes(orgId)).toEqual([
      { id: ana, address: 'ana@gmail.com', status: 'failing', version: expect.any(String), settings: gmail },
      { id: info, address: 'info@tienda.es', status: 'ok', version: expect.any(String), settings: { host: 'mail.privateemail.com', port: 993, user: 'info@tienda.es', provider: 'other' } },
    ]);

    // Connecting it again is the same row, back to ok with its new server.
    const later = new Date(Date.parse(at) + 60_000).toISOString();
    expect(await store.saveMailbox({ orgId, address: 'ana@gmail.com', settings: { ...gmail, port: 994 }, connectedBy: owner, connectedByName: 'Ana', at: later })).toBe(ana);
    expect((await store.mailboxes(orgId))[0]).toMatchObject({ id: ana, status: 'ok', settings: { port: 994 } });
    // A call that read the old password fails late: the mailbox connected since stays ok.
    await store.setMailboxStatus(orgId, ana, before.version, 'failing');
    expect((await store.mailboxes(orgId))[0]?.status).toBe('ok');

    await store.removeMailbox(orgId, info);
    expect((await store.mailboxes(orgId)).map((m) => m.address)).toEqual(['ana@gmail.com']);
  });

  it('refuses a mailbox read any other way, and IMAP for anything but a mailbox', async () => {
    const row = { org_id: orgId, kind: 'account', hint: 'otra@gmail.com', settings: {}, connected_by: owner, connected_by_name: 'Ana' };
    expect((await admin.from('connections').insert({ ...row, provider: 'correo', method: 'oauth' })).error?.message).toMatch(/connections_imap_check/);
    expect((await admin.from('connections').insert({ ...row, provider: 'notion', method: 'imap' })).error?.message).toMatch(/connections_imap_check/);
  });
});
