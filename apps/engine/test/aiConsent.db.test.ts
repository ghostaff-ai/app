// Whoever took back their permission for the AI (20261227100000_withdraw_ai_consent.sql), against a real Postgres: the
// engine keeps none of their files or voice notes, and says it as a refusal, not a failure of its own. Skipped unless a
// database is given; CI's database lane gives one (`pnpm test:db`).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseFileStore } from '../src/files';
import { supabaseVoiceNoteStore } from '../src/voiceNotes';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('a person who took back their permission for the AI, on Postgres', () => {
  let admin: SupabaseClient;
  let userId: string;
  const [orgId, agentId, threadId] = [randomUUID(), randomUUID(), randomUUID()];
  const must = async (q: PromiseLike<{ error: unknown }>) => {
    const { error } = await q;
    if (error) throw error;
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `consent-${randomUUID()}@example.test`, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    await must(admin.from('organizations').insert({ id: orgId, slug: `p-${orgId.slice(0, 8)}`, name: 'Permiso' }));
    await must(admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }));
    await must(admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Caja', ghost: 'base', department: 'direccion' }));
    await must(admin.from('threads').insert({ id: threadId, org_id: orgId, agent_id: agentId, title: 'x' }));
  });
  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', orgId);
    await admin.auth.admin.deleteUser(userId);
  });

  it('sends no file nor voice note through the engine, and does again once they agree', async () => {
    const file = () => supabaseFileStore(admin).addMessage({ id: randomUUID(), threadId, orgId, userId, passedOn: true, parts: [{ type: 'text', text: 'hola' }] });
    const note = () =>
      supabaseVoiceNoteStore(admin).addVoiceNote({
        id: randomUUID(), threadId, orgId, userId, passedOn: false, quote: null, mentions: null,
        part: { type: 'voice', path: `${orgId}/${threadId}/${randomUUID()}.m4a`, seconds: 3, transcription: 'pending' },
      } as unknown as Parameters<ReturnType<typeof supabaseVoiceNoteStore>['addVoiceNote']>[0]);
    const refused = { status: 403, code: 'ai_consent_withdrawn' };

    await must(admin.from('ai_consents').insert({ user_id: userId, version: 0, withdrawn_at: new Date().toISOString() }));
    await expect(file()).rejects.toMatchObject(refused);
    await expect(note()).rejects.toMatchObject(refused);
    expect((await admin.from('messages').select('id').eq('thread_id', threadId)).data).toEqual([]);

    await must(admin.from('ai_consents').update({ version: 1, withdrawn_at: null }).eq('user_id', userId));
    await file();
    await note();
    expect((await admin.from('messages').select('id').eq('thread_id', threadId)).data).toHaveLength(2);
  });
});
