// Which organisations may connect a preview connector (a bank), read on Postgres by the service role.
// Skipped unless a Postgres is given; CI's database lane gives one (`pnpm test:db`).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAskStore } from '../src/accountAsks';
import { supabaseChatStore } from '../src/chatStore';
import { previewAllowed, previewConnectors } from '../src/connections';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('previewAllowed, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const listed = randomUUID();
  const unlisted = randomUUID();
  let user = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    user = u.data.user.id;
    const { error } = await admin.from('organizations').insert([
      { id: listed, slug: `l-${run}`, name: 'Yo', kind: 'company', created_by: user, preview_connectors: ['banco'] },
      { id: unlisted, slug: `u-${run}`, name: 'Otra', kind: 'company', created_by: user, preview_connectors: [] },
    ]);
    if (error) throw error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().in('id', [listed, unlisted]);
    if (user) await admin.auth.admin.deleteUser(user);
  });

  it('is true only for the organisation that lists the provider', async () => {
    expect(await previewAllowed(admin, listed, 'banco')).toBe(true);
    expect(await previewAllowed(admin, listed, 'traderepublic')).toBe(false);
    expect(await previewAllowed(admin, unlisted, 'banco')).toBe(false);
  });

  it('the list itself: what the ask tool, the guides and the chat offer from (accountAsks.ts, chatStore.ts)', async () => {
    expect(await previewConnectors(admin, listed)).toEqual(['banco']);
    expect(await previewConnectors(admin, unlisted)).toEqual([]);
    expect(await previewConnectors(admin, randomUUID())).toEqual([]);
    expect(await supabaseAskStore(admin).previewConnectors(listed)).toEqual(['banco']);
    expect(await supabaseChatStore(admin).org(listed)).toEqual({ name: 'Yo', kind: 'company', previewConnectors: ['banco'], runsBetweenAnswers: false });
    expect((await supabaseChatStore(admin).org(unlisted)).previewConnectors).toEqual([]);
  });

  it('is false for an organisation that does not exist', async () => {
    expect(await previewAllowed(admin, randomUUID(), 'banco')).toBe(false);
  });
});
