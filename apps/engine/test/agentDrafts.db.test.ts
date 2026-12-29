// Agent drafts against a real Postgres, skipped unless one is given; CI's database lane gives one
// (`pnpm test:db` against the local Supabase). What the engine relies on: the chat store finds the
// draft of a draft's conversation (and none in an agent's chat), the main agent's tool writes the
// draft as the signed-in owner, and «Que empiece» makes the agent as them, its instructions owed to
// the record until the sync reads them back. It makes its own organisation and person, and removes
// them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { updateAgent } from '@ghostaff/shared/services';
import { AGENT_DRAFT_TOOL, draftTools, startDraft } from '../src/agentDrafts';
import { supabaseChatStore } from '../src/chatStore';
import { supabaseRecordStore } from '../src/recordStore';
import { asPersonFactory } from '../src/settings';
import { accessToken } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('agent drafts, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const mainId = randomUUID();
  const email = `draft-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';
  let token = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `dr-${orgId.slice(0, 8)}`, name: 'Borradores' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: mainId, org_id: orgId, name: 'Dirección', ghost: 'secretaria', department: 'direccion', is_main: true, member_default: 'talk' }),
    ]) {
      if (r.error) throw r.error;
    }
    token = await accessToken(url!, key!, email);
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('finds the draft of its conversation, writes it as the owner and starts it', async () => {
    const person = asPersonFactory(url!, key!)(token);
    const { data: draft, error } = await person.rpc('create_agent_draft', { target_org: orgId, body: 'Alguien que lea las facturas' }).single<{ id: string; thread_id: string }>();
    if (error) throw error;

    const chat = supabaseChatStore(admin);
    expect(await chat.thread(draft.thread_id)).toMatchObject({ id: draft.thread_id, agentId: mainId, draftId: draft.id, draftOpen: true, adjusts: null });
    const own = await chat.agentChat(mainId);
    expect(own).not.toBe(draft.thread_id);
    expect((await chat.thread(own))?.draftId).toBeUndefined();

    const tools = draftTools(person, draft.id);
    const written = await tools.run(AGENT_DRAFT_TOOL, { name: 'Facturas', task: 'Cada mañana lees las facturas.', routines: [{ title: 'Facturas', instruction: 'Mira las nuevas', kind: 'monthly', month_day: 1, hour: 8 }], runner: 'ghostaff' });
    expect(written.isError).toBe(false);
    expect(written.content).toContain('Ya puede pulsar «Que empiece»');
    const refused = await tools.run(AGENT_DRAFT_TOOL, { department: 'cocina' });
    expect(refused.isError).toBe(true);

    const { agentId } = await startDraft({ asPerson: asPersonFactory(url!, key!) }, userId, token, draft.id);
    const { data: agent } = await admin.from('agents').select('name, task, slug, runner').eq('id', agentId).single();
    expect(agent).toEqual({ name: 'Facturas', task: 'Cada mañana lees las facturas.', slug: 'facturas', runner: 'chat' });
    const { data: routines } = await admin.from('agent_routines').select('title, kind, month_day, hour').eq('agent_id', agentId);
    expect(routines).toEqual([{ title: 'Facturas', kind: 'monthly', month_day: 1, hour: 8 }]);

    // The same conversation adjusts it from now on, and «Ajustar con …» opens that one.
    expect(await chat.thread(draft.thread_id)).toMatchObject({ draftId: draft.id, draftOpen: false, adjusts: agentId });
    expect((await person.rpc('adjust_agent', { target_agent: agentId }).single<{ id: string }>()).data?.id).toBe(draft.id);

    // Its instructions are owed to the record (no record here took them) until the sync reads its file back.
    const sync = supabaseRecordStore(admin);
    const owed = (await sync.instructedAgents(orgId)).find((a) => a.id === agentId);
    expect(owed).toEqual({ id: agentId, slug: 'facturas', task: 'Cada mañana lees las facturas.', taskInRecord: false, taskUnwritten: true });
    await sync.setInstructions(agentId, { task: 'Cada mañana lees las facturas.', was: 'Cada mañana lees las facturas.', inRecord: true });
    const settled = (await sync.instructedAgents(orgId)).find((a) => a.id === agentId);
    expect(settled).toMatchObject({ taskInRecord: true, taskUnwritten: false });
    // New instructions an owner approves are owed again, and written over the file.
    await updateAgent(person, agentId, { task: 'Cada mañana lees las facturas y avisas.' });
    expect((await sync.instructedAgents(orgId)).find((a) => a.id === agentId)).toMatchObject({ task: 'Cada mañana lees las facturas y avisas.', taskUnwritten: true });
    // The sync that read the old text settles nothing over the new one.
    expect(await sync.setInstructions(agentId, { task: 'Cada mañana lees las facturas.', was: 'Cada mañana lees las facturas.', inRecord: true })).toBe(false);
    expect((await sync.instructedAgents(orgId)).find((a) => a.id === agentId)).toMatchObject({ taskUnwritten: true });
    await expect(startDraft({ asPerson: asPersonFactory(url!, key!) }, userId, token, draft.id)).rejects.toMatchObject({ status: 409 });
  });
});
