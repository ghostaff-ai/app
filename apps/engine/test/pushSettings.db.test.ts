// A person's push switches against a real Postgres, skipped unless one is given; CI's database lane gives
// one (`pnpm test:db`). The app's services change them as the person, and the engine's outbox store reads
// the daily summary's candidates with the hour they chose and without a company they switched off.
// It makes its own organisation, agent and person, and removes them after.

import { randomUUID } from 'node:crypto';
import { getPushSettings, setAgentFollow, setDailyPushHour, setPushPaused, setPushSwitch } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseOutboxStore } from '../src/notify';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('push settings, on Postgres', () => {
  let admin: SupabaseClient;
  let person: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const email = `push-${orgId}@example.test`;
  const password = `pw-${randomUUID()}`;
  let userId = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `ps-${orgId.slice(0, 8)}`, name: 'Avisos' }),
      await admin.from('memberships').insert({ org_id: orgId, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Redes', ghost: 'base', department: 'marketing', slug: 'redes' }),
      await admin.from('device_tokens').insert({ user_id: userId, token: `tok-${orgId}`, platform: 'android', bundle_id: 'ai.ghostaff.app.dev', time_zone: 'Europe/Madrid' }),
      await admin.from('decisions').insert({
        org_id: orgId, record_id: 'a', source_path: 'por-decidir/a.yaml', area: 'finanzas', kind: 'precio',
        question: '¿A?', context: 'ctx', proposed_by: 'finanzas', created_on: '2026-12-10',
      }),
    ]) {
      if (r.error) throw r.error;
    }
    const signer = createClient(url!, key!, { auth: { persistSession: false } });
    const session = await signer.auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    person = asPersonFactory(url!, key!)(session.data.session.access_token);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  const mine = async () => (await supabaseOutboxStore(admin).dailyCandidates()).filter((c) => c.userId === userId);

  it('starts with everything on and the summary at 9', async () => {
    expect(await getPushSettings(person)).toEqual({ paused: false, dailyHour: 9, mutes: [], follows: [] });
    expect(await mine()).toEqual([{ userId, timeZone: 'Europe/Madrid', dailyHour: 9, orgId, orgName: 'Avisos', waiting: 1 }]);
  });

  it('keeps what the person switches, and the engine reads it', async () => {
    await setPushSwitch(person, { orgId, agentId, kind: 'reply', on: false });
    await setDailyPushHour(person, 7);
    await setPushPaused(person, true);
    expect(await getPushSettings(person)).toEqual({ paused: true, dailyHour: 7, mutes: [{ orgId, agentId, kind: 'reply' }], follows: [] });
    expect(await mine()).toEqual([]);

    await setPushPaused(person, false);
    expect((await mine()).map((c) => c.dailyHour)).toEqual([7]);

    await setPushSwitch(person, { orgId, agentId: null, kind: 'daily', on: false });
    expect(await mine()).toEqual([]);
    await setPushSwitch(person, { orgId, agentId: null, kind: 'daily', on: true });
    await setPushSwitch(person, { orgId, agentId, kind: 'reply', on: true });
    expect((await getPushSettings(person)).mutes).toEqual([]);
  });

  it('keeps whether the person hears an agent, and reads it back', async () => {
    await setAgentFollow(person, agentId, true);
    expect((await getPushSettings(person)).follows).toEqual([{ orgId, agentId, on: true }]);
    await setAgentFollow(person, agentId, false);
    expect((await getPushSettings(person)).follows).toEqual([{ orgId, agentId, on: false }]);
    await expect(setAgentFollow(person, randomUUID(), true)).rejects.toMatchObject({ code: '42501' });
  });

  it('refuses an organisation the person is not in', async () => {
    await expect(setPushSwitch(person, { orgId: randomUUID(), agentId: null, kind: 'all', on: false })).rejects.toMatchObject({ code: '42501' });
  });
});
