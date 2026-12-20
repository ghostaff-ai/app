// The parts a ghost can wear, against a real Postgres, skipped unless one is given; CI's database lane gives one
// (`pnpm test:db`). public.ghost_parts is the one list (ghost-creator.md): anyone signed in reads it, and each row's
// model is a file in supabase/storage/ghost-parts/, which deploys upload to the bucket. The rows and the folder are
// two copies of one fact, so this fails when they differ: a row whose file is missing or another size, or a file
// no row names. Then an owner dresses an agent through the service the screen and the tool call, and the agent
// reads back dressed.

import { randomUUID } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ghostPartUrl, getAgent, listGhostParts, setAgentAppearance } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the parts a ghost can wear, on Postgres', () => {
  let admin: SupabaseClient;
  let owner: SupabaseClient;
  let ownerId = '';
  const orgId = randomUUID();
  const agentId = randomUUID();

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `gp-${orgId.slice(0, 8)}`, name: 'Disfraces' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas' }),
    ]) {
      if (r.error) throw r.error;
    }
    const email = `owner-${orgId}@example.test`;
    const password = `pw-${randomUUID()}`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    ownerId = data.user.id;
    const m = await admin.from('memberships').insert({ org_id: orgId, user_id: ownerId, role: 'owner', display_name: 'Ana' });
    if (m.error) throw m.error;
    const session = await createClient(url!, key!, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    owner = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (ownerId) await admin.auth.admin.deleteUser(ownerId);
  });

  it('are read by anyone signed in, each with its model, the same files as supabase/storage/ghost-parts/', async () => {
    const parts = await listGhostParts(owner);
    const { data: rows, error } = await admin.from('ghost_parts').select('part');
    if (error) throw error;
    expect(parts.map((p) => p.part).sort()).toEqual((rows ?? []).map((r) => r.part).sort());
    expect(parts.length).toBeGreaterThan(0);
    const folder = fileURLToPath(new URL('../../../supabase/storage/ghost-parts', import.meta.url));
    expect(readdirSync(folder).sort()).toEqual(parts.map((p) => p.model).sort());
    for (const p of parts) expect([p.model, statSync(join(folder, p.model)).size]).toEqual([p.model, p.bytes]);
    expect(ghostPartUrl(owner, parts[0]!)).toBe(`${url}/storage/v1/object/public/ghost-parts/${parts[0]!.model}`);
  });

  it('cannot be changed by a member, only by a migration', async () => {
    const changed = await owner.from('ghost_parts').update({ name: 'Corona' }).eq('part', 'beret').select();
    expect(changed.error?.code).toBe('42501');
    const { data } = await admin.from('ghost_parts').select('name').eq('part', 'beret').single();
    expect(data?.name).toBe('Boina');
  });

  it('dress an agent through the service, and it reads back dressed; null puts its ghost back', async () => {
    expect((await getAgent(owner, agentId))?.appearance).toBeNull();
    await setAgentAppearance(owner, agentId, { parts: { head: 'beret', body: 'jacket' } });
    const stored = await admin.from('agents').select('appearance').eq('id', agentId).single();
    expect(stored.data?.appearance).toEqual({ parts: { head: 'beret', body: 'jacket' } });
    expect((await getAgent(owner, agentId))?.appearance).toEqual({ parts: { head: 'beret', body: 'jacket' } });
    await setAgentAppearance(owner, agentId, null);
    expect((await getAgent(owner, agentId))?.appearance).toBeNull();
  });
});
