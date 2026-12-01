// The channels' store against a real Postgres, skipped unless one is given; CI's database lane gives
// one. Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// It makes its own people and spaces, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseChannelStore } from '../src/channels/store';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the channels’ store, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const personal = randomUUID();
  const company = randomUUID();
  const users = { ana: '', bea: '' };
  const phone = `+3460${Date.now().toString().slice(-7)}`;

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const who of ['ana', 'bea'] as const) {
      const { data, error } = await admin.auth.admin.createUser({ email: `${who}-${run}@example.test`, email_confirm: true });
      if (error) throw error;
      users[who] = data.user.id;
    }
    const orgs = await admin.from('organizations').insert([
      { id: personal, slug: `p-${run}`, name: 'Personal', kind: 'personal', created_by: users.ana },
      { id: company, slug: `c-${run}`, name: 'Acme', kind: 'company', created_by: users.bea },
    ]);
    if (orgs.error) throw orgs.error;
    const m = await admin.from('memberships').insert([
      { org_id: personal, user_id: users.ana, role: 'owner', display_name: 'Ana' },
      { org_id: company, user_id: users.ana, role: 'member', display_name: 'Ana' },
    ]);
    if (m.error) throw m.error;
    const a = await admin.from('agents').insert({ org_id: personal, name: 'Dirección', ghost: 'secretaria', department: 'direccion', is_main: true, member_default: 'talk' });
    if (a.error) throw a.error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().in('id', [personal, company]);
    for (const id of Object.values(users)) if (id) await admin.auth.admin.deleteUser(id);
    await admin.from('channel_messages').delete().like('external_message_id', `wamid.${run}%`);
  });

  it('sees a message id once, and again once forgotten', async () => {
    const store = supabaseChannelStore(admin);
    const id = `wamid.${run}.1`;
    expect(await store.firstSight('whatsapp', id)).toBe(true);
    expect(await store.firstSight('whatsapp', id)).toBe(false);
    expect(await store.firstSight('instagram', id)).toBe(true);
    await store.forget('whatsapp', id);
    expect(await store.firstSight('whatsapp', id)).toBe(true);
  });

  it('links with a person\'s live code, once, and finds the link by sender', async () => {
    const store = supabaseChannelStore(admin);
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const fresh = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    const code = await admin
      .from('channel_link_codes')
      .insert({ code: fresh, user_id: users.ana, channel: 'whatsapp', expires_at: new Date(Date.now() + 60_000).toISOString() })
      .select('code')
      .single<{ code: string }>();
    if (code.error) throw code.error;
    expect(await store.linkOf('whatsapp', phone)).toBeNull();
    expect(await store.link(code.data.code.toLowerCase(), 'whatsapp', phone)).toBe(users.ana);
    expect(await store.link(code.data.code, 'whatsapp', phone)).toBeNull();
    expect(await store.linkOf('whatsapp', phone)).toEqual({ userId: users.ana, spaceId: null });
    expect(await store.linkOf('instagram', phone)).toBeNull();
  });

  it('lists the person\'s spaces with their main agent and which is their own', async () => {
    const store = supabaseChannelStore(admin);
    const spaces = (await store.spacesOf(users.ana)).sort((a, b) => a.name.localeCompare(b.name));
    expect(spaces).toEqual([
      { orgId: company, name: 'Acme', personal: false, mainAgentId: null },
      { orgId: personal, name: 'Personal', personal: true, mainAgentId: expect.any(String) },
    ]);
    expect(await store.spacesOf(users.bea)).toEqual([]);
  });
});
