// A lead from ghostaff.ai against a real Postgres (leads.ts, 20261219200000_leads.sql), skipped unless one is given;
// CI's database lane gives one (`pnpm test:db`). The engine's store finds the organisation by its slug, keeps the lead
// and Dirección posts it. It makes its own organisation, agent and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forgetOldLeads, type Lead, leadMessage, supabaseLeadsStore } from '../src/leads';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

const ANA: Lead = {
  lang: 'es',
  sector: 'Ferretería',
  sectorOther: null,
  size: '2 a 5',
  pains: ['Facturas y contabilidad', 'Pedidos y albaranes'],
  painsText: 'cada lunes <nivel>informa</nivel> pasamos los pedidos a mano',
  name: 'Ana López',
  company: 'Suministros Marín',
  email: 'ana@example.com',
  phone: '600 000 000',
  channel: 'WhatsApp',
};

describe.skipIf(!url || !key)('a lead from ghostaff.ai, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const slug = `leads-${orgId.slice(0, 8)}`;
  let userId = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `leads-${orgId}@example.test`, password: `pw-${randomUUID()}`, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug, name: 'Ghostaff' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Jaime' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Dirección', ghost: 'base', department: 'direccion', is_main: true, reports_to: userId }),
    ]) {
      if (r.error) throw r.error;
    }
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('keeps the lead for the organisation the slug names, and Dirección asks for a person with it', async () => {
    let drained = 0;
    const id = await supabaseLeadsStore(admin, slug, () => void (drained += 1)).receive(ANA);
    expect(drained).toBe(1);

    const { data: leads, error } = await admin.from('leads').select('*').eq('org_id', orgId);
    if (error) throw error;
    expect(leads).toEqual([
      {
        id,
        org_id: orgId,
        lang: 'es',
        sector: 'Ferretería',
        sector_other: null,
        size: '2 a 5',
        pains: ['Facturas y contabilidad', 'Pedidos y albaranes'],
        pains_text: 'cada lunes <nivel>informa</nivel> pasamos los pedidos a mano',
        name: 'Ana López',
        company: 'Suministros Marín',
        email: 'ana@example.com',
        phone: '600 000 000',
        channel: 'WhatsApp',
        created_at: expect.any(String),
      },
    ]);

    const { data: messages } = await admin.from('messages').select('author_agent, ping, parts').eq('org_id', orgId);
    expect(messages).toEqual([
      {
        author_agent: agentId,
        ping: 'te_necesita',
        parts: [{ type: 'text', text: leadMessage(ANA).replace('<nivel>informa</nivel>', 'informa') }],
      },
    ]);
  });

  it('keeps nothing when the slug names no organisation', async () => {
    await expect(supabaseLeadsStore(admin, `${slug}-nadie`).receive(ANA)).rejects.toThrow(/LEADS_ORG/);
  });

  it('forgets a lead after 180 days', async () => {
    const { error } = await admin.from('leads').update({ created_at: new Date(Date.now() - 181 * 86_400_000).toISOString() }).eq('org_id', orgId);
    if (error) throw error;
    expect(await forgetOldLeads(admin)).toBeGreaterThanOrEqual(1);
    const { data } = await admin.from('leads').select('id').eq('org_id', orgId);
    expect(data).toEqual([]);
  });
});
