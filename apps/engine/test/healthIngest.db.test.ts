// A band's records into a personal space against a real Postgres (healthIngest.ts, 20261219300000_health_band.sql),
// skipped unless one is given; CI's database lane gives one (`pnpm test:db`). It makes its own person, personal space
// and company, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type HealthIngestDeps, ingestHealth, ownSpaceAsPerson, supabaseHealthIngestStore } from '../src/healthIngest';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('a band\'s records, on Postgres', () => {
  let admin: SupabaseClient;
  let deps: HealthIngestDeps;
  let token = '';
  let userId = '';
  const personal = randomUUID();
  const company = randomUUID();
  const email = `band-${personal}@example.test`;
  const password = `pw-${randomUUID()}`;
  const device = `AA:BB:${personal.slice(0, 8)}`;

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    for (const r of [
      await admin.from('organizations').insert({ id: personal, slug: `band-${personal.slice(0, 8)}`, name: 'Personal', kind: 'personal', created_by: userId }),
      await admin.from('organizations').insert({ id: company, slug: `bandco-${company.slice(0, 8)}`, name: 'Empresa', kind: 'company', created_by: userId }),
      await admin.from('memberships').insert({ org_id: personal, user_id: userId, role: 'owner', display_name: 'Ana' }),
      await admin.from('memberships').insert({ org_id: company, user_id: userId, role: 'owner', display_name: 'Ana' }),
    ]) {
      if (r.error) throw r.error;
    }
    const signer = createClient(url!, key!, { auth: { persistSession: false } });
    const session = await signer.auth.signInWithPassword({ email, password });
    if (session.error) throw session.error;
    token = session.data.session.access_token;
    deps = { store: supabaseHealthIngestStore(admin), isOwnSpace: ownSpaceAsPerson(asPersonFactory(url!, key!)) };
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().in('id', [personal, company]);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  const sample = (date: string, time: string, steps: number) => ({
    kind: 'sample',
    externalId: `sample:${date}T${time}`,
    startsAt: `${date}T${time}:00Z`,
    endsAt: null,
    payload: { date, time, heart_rate_bpm: 60, steps, calories_kcal: 1, distance_m: 10, raw: {} },
  });
  /** 11 consecutive minutes of 10 intervals alternating 1000 / 1020 ms: 109 pairs, an RMSSD of 20. */
  const night = (date: string) =>
    Array.from({ length: 11 }, (_, i) => ({
      kind: 'rr',
      externalId: `rr:${date}T03:${String(i).padStart(2, '0')}`,
      startsAt: null,
      endsAt: null,
      payload: { date, time: `03:${String(i).padStart(2, '0')}`, block: i, rr_ms: Array.from({ length: 10 }, (_, j) => (j % 2 === 0 ? 1000 : 1020)), raw: [] },
    }));
  const body = (orgId: string, records: unknown[], consentVersion = 'band-bridge-v1') => ({
    orgId,
    provider: 'veepoo',
    device: { id: device, model: 'G band', firmware: '1.0' },
    consentVersion,
    records,
  });

  const metrics = async () => {
    const { data, error } = await admin.schema('health').from('metrics').select('day, metric, value, source').eq('org_id', personal).order('day').order('metric');
    if (error) throw error;
    return data;
  };

  it('keeps records, device and daily metrics, recomputes only the days touched, and is idempotent', async () => {
    const first = body(personal, [sample('2026-12-18', '10:00', 100), sample('2026-12-19', '10:00', 200), ...night('2026-12-19')]);
    expect(await ingestHealth(deps, token, first)).toEqual({ records: 13, days: ['2026-12-18', '2026-12-19'] });
    expect(await ingestHealth(deps, token, first)).toEqual({ records: 13, days: ['2026-12-18', '2026-12-19'] });

    const { data: records, error } = await admin.schema('health').from('records').select('kind, external_id, payload').eq('org_id', personal);
    if (error) throw error;
    expect(records).toHaveLength(14);
    expect(records!.find((r) => r.kind === 'device')).toEqual({ kind: 'device', external_id: `device:${device}`, payload: { model: 'G band', firmware: '1.0' } });
    const m = await metrics();
    expect(m).toContainEqual({ day: '2026-12-19', metric: 'hrv_ms', value: 20, source: 'veepoo' });
    expect(m).toContainEqual({ day: '2026-12-19', metric: 'steps', value: 200, source: 'veepoo' });
    expect(m).toContainEqual({ day: '2026-12-18', metric: 'steps', value: 100, source: 'veepoo' });

    // A later sample of one day, with a new consent: that day's sum grows, the other day and the consent stay.
    const day18 = m.filter((x) => x.day === '2026-12-18');
    expect(await ingestHealth(deps, token, body(personal, [sample('2026-12-19', '10:05', 50)], 'band-bridge-v2'))).toEqual({ records: 1, days: ['2026-12-19'] });
    const after = await metrics();
    expect(after).toContainEqual({ day: '2026-12-19', metric: 'steps', value: 250, source: 'veepoo' });
    expect(after).toContainEqual({ day: '2026-12-19', metric: 'hrv_ms', value: 20, source: 'veepoo' });
    expect(after.filter((x) => x.day === '2026-12-18')).toEqual(day18);
    const { data: sources } = await admin.schema('health').from('sources').select('provider, external_user_id, consent_version').eq('org_id', personal);
    expect(sources).toEqual([{ provider: 'veepoo', external_user_id: device, consent_version: 'band-bridge-v1' }]);
  });

  it('refuses a company the person owns: health goes only into their own personal space', async () => {
    await expect(ingestHealth(deps, token, body(company, [sample('2026-12-19', '10:00', 1)]))).rejects.toMatchObject({ status: 403, code: 'not_own_space' });
    const { count } = await admin.schema('health').from('sources').select('id', { count: 'exact', head: true }).eq('org_id', company);
    expect(count).toBe(0);
  });
});
