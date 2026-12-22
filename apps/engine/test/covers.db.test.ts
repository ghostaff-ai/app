// Programme covers against a real Postgres, skipped unless one is given; CI's database lane gives one (`pnpm
// test:db` against the local Supabase). covers.test.ts drives a fake of this store; this checks the tables keep what
// it assumes: the newest image of the agent by its name, never another agent's or a file that isn't an image; the
// programme found by the name it is published under; the agent by its slug. Signing a link needs storage, which CI's
// lane runs without. It makes its own organisation and agents, and removes them after.

import { randomUUID } from 'node:crypto';
import { listPrograms, setProgramCover } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChatAgent } from '../src/chat';
import { supabaseCoverStore } from '../src/covers';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('covers, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  let userId = '';
  const orgId = randomUUID();
  const email = `covers-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  const firstId = randomUUID();
  const programId = randomUUID();
  const agentId = randomUUID();
  const otherId = randomUUID();
  const threadId = randomUUID();
  const agent: ChatAgent = { id: agentId, orgId, name: 'Productor', ghost: 'base', department: 'marketing' };
  const doc = (name: string, mediaType = 'image/png', id = randomUUID()) => ({ type: 'document', path: `${orgId}/${threadId}/${id}/${name}`, mediaType, name, size: 10 });
  const message = (author: string, parts: unknown[], at: string) => ({
    id: randomUUID(),
    thread_id: threadId,
    org_id: orgId,
    author_kind: 'agent',
    author_agent: author,
    author_name: 'x',
    parts,
    state: 'done',
    created_at: at,
  });
  const newest = doc('Portada.png');

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `cv-${orgId.slice(0, 8)}`, name: 'Portadas' }),
      await admin.from('agents').insert([
        { id: agentId, org_id: orgId, name: 'Productor', ghost: 'base', department: 'marketing', slug: 'productor' },
        { id: otherId, org_id: orgId, name: 'Legal', ghost: 'base', department: 'legal', slug: 'legal' },
      ]),
      await admin.from('threads').insert({ id: threadId, org_id: orgId, agent_id: agentId, kind: 'agent', title: 'Productor' }),
      await admin.from('messages').insert([
        { ...message(agentId, [doc('Portada.png', 'image/png', firstId)], '2026-12-01T09:00:00Z'), id: firstId },
        message(agentId, [{ type: 'text', text: 'Aquí va' }, newest], '2026-12-07T09:00:00Z'),
        message(agentId, [doc('Guion.png', 'application/pdf')], '2026-12-07T09:00:00Z'),
        message(otherId, [doc('Legal.png')], '2026-12-07T09:00:00Z'),
      ]),
      await admin.from('programs').insert({ id: programId, org_id: orgId, agent_id: agentId, key: 'la mesa', name: 'La Mesa' }),
      // listPrograms shows a programme once it has an episode.
      await admin.from('episodes').insert({
        org_id: orgId,
        program_id: programId,
        agent_id: agentId,
        number: 1,
        title: 'Semana 1',
        published_on: '2026-12-07',
        summary: 'Uno.',
        audios: [{ lang: 'es', path: `${orgId}/${threadId}/a.mp3`, mediaType: 'audio/mpeg' }],
      }),
    ]) {
      if (r.error) throw r.error;
    }
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    const m = await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' });
    if (m.error) throw m.error;
    const signer = createClient(url!, key!, { auth: { persistSession: false } });
    const session = await signer.auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    person = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('finds the agent’s newest image by its name, never another agent’s or a file that is not an image', async () => {
    const store = supabaseCoverStore(admin);
    expect(await store.agentImage(orgId, agentId, 'Portada.png')).toBe(newest.path);
    expect(await store.agentImage(orgId, agentId, 'Legal.png')).toBeNull();
    expect(await store.agentImage(orgId, agentId, 'Guion.png')).toBeNull();
    expect(await store.agentImage(orgId, otherId, 'Legal.png')).toMatch(/Legal\.png$/);
  });

  it('sets the cover of the programme published under that name, and finds no other', async () => {
    const store = supabaseCoverStore(admin);
    expect(await store.setCover(agent, ' la MESA ', newest.path)).toBe(true);
    expect(await store.setCover(agent, 'Otro', newest.path)).toBe(false);
    expect(await store.setCover({ ...agent, id: otherId }, 'La Mesa', newest.path)).toBe(false);
    const { data } = await admin.from('programs').select('cover').eq('org_id', orgId);
    expect(data).toEqual([{ cover: newest.path }]);
  });

  it('finds an agent by its slug in its organisation', async () => {
    const store = supabaseCoverStore(admin);
    expect(await store.agentBySlug(orgId, 'productor')).toBe(agentId);
    expect(await store.agentBySlug(orgId, 'nadie')).toBeNull();
    expect(await store.agentBySlug(randomUUID(), 'productor')).toBeNull();
  });

  it('a person gives the programme another of the agent’s images through the service, and reads it back', async () => {
    await setProgramCover(person, programId, firstId);
    const [after] = await listPrograms(person, orgId);
    expect(after!.cover).toBe(`${orgId}/${threadId}/${firstId}/Portada.png`);
  });
});
