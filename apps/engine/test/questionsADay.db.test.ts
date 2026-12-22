// The daily limit of questions as the engine applies it (questionsADay.ts), on Postgres: skipped unless one is given
// (`pnpm test:db`). Which ones go first and what never waits is questions_a_day.test.sql's.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdQuestions } from '../src/questionsADay';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the questions of the day, on Postgres', () => {
  let admin: SupabaseClient;
  let ana = '';
  const org = randomUUID();
  const today = new Date().toISOString().slice(0, 10);
  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  const held = async () => (check(await admin.from('decision_snoozes').select('decision_id').eq('org_id', org).eq('held', true)) ?? []).length;

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-${org.slice(0, 8)}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    ana = u.data.user.id;
    check(await admin.from('organizations').insert({ id: org, slug: `q${org.slice(0, 8)}`, name: 'Preguntas', runs_between_answers: true }));
    check(await admin.from('memberships').insert({ org_id: org, user_id: ana, role: 'owner', display_name: 'Ana' }));
    // Around midday for Ana whatever the time is: nobody is asked at night. Etc/GMT's names count the hours backwards.
    const ahead = 12 - new Date().getUTCHours();
    const zone = `Etc/GMT${ahead > 0 ? `-${ahead}` : ahead < 0 ? `+${-ahead}` : ''}`;
    check(await admin.from('device_tokens').insert({ token: `t-${org}`, user_id: ana, platform: 'android', bundle_id: 'x', time_zone: zone }));
  });

  afterAll(async () => {
    check(await admin.from('organizations').delete().eq('id', org));
    if (ana) await admin.auth.admin.deleteUser(ana);
  });

  it('holds what the record brings past five, as the sync writes it, and lets it go when the limit is taken away', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ org_id: org, record_id: `q${i}`, source_path: `por-decidir/q${i}.yaml`, area: 'x', kind: 'precio', question: '¿?', context: 'c', proposed_by: 'x', created_on: today }));
    check(await admin.from('decisions').upsert(rows, { onConflict: 'org_id,record_id' }));
    expect(await held()).toBe(2);
    expect(await holdQuestions(admin)).toBeGreaterThanOrEqual(2);
    check(await admin.from('decisions').upsert(rows, { onConflict: 'org_id,record_id' }));
    expect(await held()).toBe(2);
    check(await admin.from('organizations').update({ runs_between_answers: false }).eq('id', org));
    await holdQuestions(admin);
    expect(await held()).toBe(0);
  });
});
