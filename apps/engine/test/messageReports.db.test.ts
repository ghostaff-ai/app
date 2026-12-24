// The agents' messages people report (messageReports.ts, 20261224950000_store_requirements.sql) against a real Postgres,
// skipped unless one is given; CI's database lane gives one (`pnpm test:db`). It makes its own organisations and person, and
// removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forgetOldReports, tellReports } from '../src/messageReports';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('reported messages, on Postgres', () => {
  let admin: SupabaseClient;
  const customer = randomUUID();
  const ghostaff = randomUUID();
  const slug = `reports-${ghostaff.slice(0, 8)}`;
  let userId = '';
  const report = async () => {
    const { data, error } = await admin.from('message_reports').insert({ org_id: customer, user_id: userId, reason: 'offensive', said: 'algo feo', carried: [] }).select('id').single();
    if (error) throw error;
    return data.id as string;
  };
  const row = async (id: string) => (await admin.from('message_reports').select('told_at').eq('id', id).maybeSingle()).data;

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `reports-${ghostaff}@example.test`, password: `pw-${randomUUID()}`, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert([{ id: customer, slug: `cliente-${customer.slice(0, 8)}`, name: 'Panadería' }, { id: ghostaff, slug, name: 'Ghostaff' }]),
      await admin.from('memberships').insert({ org_id: ghostaff, user_id: userId, role: 'owner', display_name: 'Jaime' }),
      await admin.from('agents').insert({ org_id: ghostaff, name: 'Dirección', ghost: 'base', department: 'direccion', is_main: true, reports_to: userId }),
    ])
      if (r.error) throw r.error;
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().in('id', [customer, ghostaff]);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('fails while one waits and there is nobody to tell, and it goes on waiting', async () => {
    const id = await report();
    await expect(tellReports(admin, '')).rejects.toThrow(/REPORTS_ORG/);
    await expect(tellReports(admin, `${slug}-nadie`)).rejects.toThrow(/REPORTS_ORG/);
    expect(await row(id)).toEqual({ told_at: null });
  });

  it('tells the founders once, without what was said, even when two ticks meet', async () => {
    const told = await Promise.all([tellReports(admin, slug), tellReports(admin, slug)]);
    expect(told.filter((n) => n > 0)).toHaveLength(1);
    const { data } = await admin.from('messages').select('parts, ping').eq('org_id', ghostaff);
    expect(data).toHaveLength(1);
    expect(data![0]!.ping).toBe('te_necesita');
    expect(JSON.stringify(data![0]!.parts)).toContain('Han denunciado');
    expect(JSON.stringify(data![0]!.parts)).not.toMatch(/algo feo|Panadería/);
    expect(await tellReports(admin, slug)).toBe(0);
  });

  it('forgets one after 180 days', async () => {
    const [old, recent] = [await report(), await report()];
    const { error } = await admin.from('message_reports').update({ created_at: new Date(Date.now() - 181 * 86_400_000).toISOString() }).eq('id', old);
    if (error) throw error;
    expect(await forgetOldReports(admin)).toBeGreaterThanOrEqual(1);
    expect(await row(old)).toBeNull();
    expect(await row(recent)).not.toBeNull();
  });
});
