// Where a card started (card-screen.md, PR 4): the chat message a decision was asked in, and a photo proposal
// written in, tied to its title, on Postgres. Skipped unless a Postgres is given; CI's database lane gives one (`pnpm test:db`).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { markProposalOrigin } from '../src/photo';
import { supabaseRecordStore } from '../src/recordStore';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('where a photo proposal started, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const agent = randomUUID();
  const bare = randomUUID();
  const thread = randomUUID();
  const message = randomUUID();
  let user = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    user = u.data.user.id;
    const steps = [
      () => admin.from('organizations').insert({ id: org, slug: `o-${run}`, name: 'Acme', kind: 'company', created_by: user }),
      () =>
        admin.from('agents').insert([
          { id: agent, org_id: org, name: 'Dirección', ghost: 'secretaria', department: 'direccion' },
          { id: bare, org_id: org, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas' },
        ]),
      () => admin.from('threads').insert({ id: thread, org_id: org, agent_id: agent, title: 'Dirección' }),
      () => admin.from('messages').insert({ id: message, thread_id: thread, org_id: org, author_kind: 'agent', author_agent: agent, author_name: 'Dirección', parts: [] }),
      () =>
        admin.from('agent_photos').insert([
          { agent_id: agent, org_id: org, sha: 'x', proposal: { title: 'Pendiente de cobro', why: null, block: { kind: 'figure', title: 'Pendiente de cobro', value: 3 } } },
          { agent_id: bare, org_id: org, sha: 'y' },
        ]),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', org);
    if (user) await admin.auth.admin.deleteUser(user);
  });

  it('points the proposal the agent has now at the message, by its title', async () => {
    await markProposalOrigin(admin, agent, message);
    const { data } = await admin.from('agent_photos').select('proposal_origin_message, proposal_origin_title').eq('agent_id', agent).single();
    expect(data).toEqual({ proposal_origin_message: message, proposal_origin_title: 'Pendiente de cobro' });
  });

  it('keeps where a proposal started when the photo is saved again with it', async () => {
    const later = randomUUID();
    const ins = await admin.from('messages').insert({ id: later, thread_id: thread, org_id: org, author_kind: 'agent', author_agent: agent, author_name: 'Dirección', parts: [] });
    if (ins.error) throw ins.error;
    await markProposalOrigin(admin, agent, later);
    const { data } = await admin.from('agent_photos').select('proposal_origin_message').eq('agent_id', agent).single();
    expect(data).toEqual({ proposal_origin_message: message });
  });

  it('points a decision at the agent that asked it and the message it asked in', async () => {
    const ins = await admin.from('decisions').insert({
      org_id: org, record_id: `d-${run}`, source_path: `por-decidir/d-${run}.yaml`, area: 'direccion', kind: 'k', question: '¿Sí?', context: 'c', proposed_by: 'direccion', created_on: '2026-12-07',
    });
    if (ins.error) throw ins.error;
    const id = await supabaseRecordStore(admin).pointDecision(org, `d-${run}`, agent, message);
    const { data } = await admin.from('decisions').select('id, agent_id, origin_message').eq('record_id', `d-${run}`).single();
    expect(data).toEqual({ id, agent_id: agent, origin_message: message });
  });

  it('notes nothing for an agent with no proposal', async () => {
    await markProposalOrigin(admin, bare, message);
    const { data } = await admin.from('agent_photos').select('proposal_origin_message').eq('agent_id', bare).single();
    expect(data).toEqual({ proposal_origin_message: null });
  });
});
