// The interview's store against a real Postgres, skipped unless one is given; CI's database lane gives one.
// It checks what the fake store (fixtures/fakeInterviews.ts) promises: `begin` leaves an existing row alone,
// `cover` adds keys once each in one statement, and a nudge is claimed once. Against the local Supabase:
//
//   pnpm test:db
//
// It makes its own organisation and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseInterviewStore } from '../src/interview';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the interview’s store, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  let userId = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `iv-${orgId}@example.test`, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    const org = await admin.from('organizations').insert({ id: orgId, slug: `iv-${orgId.slice(0, 8)}`, name: 'Entrevista', kind: 'personal' });
    if (org.error) throw org.error;
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('begins once, covers once each, and claims a nudge once', async () => {
    const store = supabaseInterviewStore(admin);
    expect(await store.get(orgId)).toBeNull();
    expect(await store.begin(orgId, 'offered', userId)).toMatchObject({ orgId, status: 'offered', covered: [], nudges: 0, startedBy: userId });
    expect(await store.begin(orgId, 'open', userId)).toBeNull();
    expect((await store.get(orgId))?.status).toBe('offered');

    await store.update(orgId, { status: 'open' });
    expect((await store.cover(orgId, ['vida', 'oficio'])).covered).toEqual(['oficio', 'vida']);
    expect((await store.cover(orgId, ['oficio', 'herramientas'])).covered).toEqual(['herramientas', 'oficio', 'vida']);
    expect((await store.live()).map((r) => r.orgId)).toContain(orgId);

    const read = (await store.get(orgId))!;
    const at = new Date('2026-11-19T09:30:00.000Z');
    expect(await store.claimNudge(read, at)).toBe(true);
    expect(await store.claimNudge(read, at)).toBe(false);
    const after = (await store.get(orgId))!;
    expect(after).toMatchObject({ nudges: 1 });
    expect(new Date(after.lastNudgedAt!).toISOString()).toBe(at.toISOString());
    expect(await store.claimNudge(after, new Date('2026-11-20T09:30:00.000Z'))).toBe(true);
    const third = (await store.get(orgId))!;
    expect(await store.claimNudge(third, new Date('2026-11-21T09:30:00.000Z'))).toBe(true);
    // Three nudges: no longer among the live ones, until someone writes.
    expect((await store.live()).map((r) => r.orgId)).not.toContain(orgId);
    await store.resetNudges(orgId);
    expect((await store.get(orgId))?.nudges).toBe(0);
    expect((await store.live()).map((r) => r.orgId)).toContain(orgId);

    // An interview someone accepted is no longer an offer to take back.
    await store.withdrawOffer(orgId, userId);
    expect((await store.get(orgId))?.status).toBe('open');
  });

  it('takes back only the offer its maker made, while it is still an offer', async () => {
    const store = supabaseInterviewStore(admin);
    const other = randomUUID();
    await admin.from('space_interviews').delete().eq('org_id', orgId);
    await store.begin(orgId, 'offered', userId);
    await store.withdrawOffer(orgId, other);
    expect((await store.get(orgId))?.status).toBe('offered');
    await store.withdrawOffer(orgId, userId);
    expect(await store.get(orgId)).toBeNull();
  });
});
