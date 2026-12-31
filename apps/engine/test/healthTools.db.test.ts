// The agents' health reads against a real Postgres (healthTools.ts, 20261221100001_health_readers.sql), skipped
// unless one is given; CI's database lane gives one (`pnpm test:db`). It makes two people, each with a personal space
// and a band, and a company, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseHealthIngestStore } from '../src/healthIngest';
import { supabaseWorkoutStore } from '../src/healthTraining';
import { healthToolsOf, type HealthReadStore, supabaseHealthReadStore } from '../src/healthTools';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the agents\' health reads, on Postgres', () => {
  let admin: SupabaseClient;
  let store: HealthReadStore;
  const users: string[] = [];
  const mine = randomUUID();
  const theirs = randomUUID();
  const company = randomUUID();
  const mySource = randomUUID();
  const theirSource = randomUUID();

  const ok = (r: { error: unknown }) => {
    if (r.error) throw r.error;
  };
  const record = (org: string, source: string, provider: string, kind: string, externalId: string, payload: object, startsAt: string | null = null, endsAt: string | null = null) => ({
    org_id: org,
    source_id: source,
    provider,
    kind,
    external_id: externalId,
    starts_at: startsAt,
    ends_at: endsAt,
    payload,
    updated_at: new Date().toISOString(),
  });
  const metric = (org: string, source: string, provider: string, day: string, name: string, value: number, unit: string) => ({
    org_id: org,
    source_id: source,
    source: provider,
    day,
    metric: name,
    value,
    unit,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    store = supabaseHealthReadStore(admin);
    for (const who of ['ana', 'bea']) {
      const { data, error } = await admin.auth.admin.createUser({ email: `${who}-${mine}@example.test`, password: `pw-${randomUUID()}`, email_confirm: true });
      if (error) throw error;
      users.push(data.user.id);
    }
    const [ana, bea] = users as [string, string];
    ok(await admin.from('organizations').insert([
      { id: mine, slug: `hr-${mine.slice(0, 8)}`, name: 'Personal', kind: 'personal', created_by: ana },
      { id: theirs, slug: `hr-${theirs.slice(0, 8)}`, name: 'Personal', kind: 'personal', created_by: bea },
      { id: company, slug: `hrco-${company.slice(0, 8)}`, name: 'Empresa', kind: 'company', created_by: ana },
    ]));
    ok(await admin.from('memberships').insert([
      { org_id: mine, user_id: ana, role: 'owner', display_name: 'Ana' },
      { org_id: theirs, user_id: bea, role: 'owner', display_name: 'Bea' },
      { org_id: company, user_id: ana, role: 'owner', display_name: 'Ana' },
    ]));
    const h = admin.schema('health');
    ok(await h.from('sources').insert([
      { id: mySource, org_id: mine, provider: 'veepoo', external_user_id: 'AA:BB', consented_at: '2026-12-20T13:00:00Z', consent_version: 'band-bridge-v1' },
      { id: theirSource, org_id: theirs, provider: 'whoop', external_user_id: '42', consented_at: '2026-11-23T10:00:00Z', consent_version: 'import-v1' },
    ]));
    ok(await h.from('records').insert([
      record(mine, mySource, 'veepoo', 'device', 'device:AA:BB', { model: 'H7', firmware: '00.72.01' }),
      record(mine, mySource, 'veepoo', 'sample', 'sample:2026-12-21T16:05', { date: '2026-12-21', time: '16:05', heart_rate_bpm: 80, steps: 10, raw: { big: 'x'.repeat(100) } }, '2026-12-21T15:05:00Z'),
      record(mine, mySource, 'veepoo', 'sample', 'sample:2026-12-21T16:00', { date: '2026-12-21', time: '16:00', heart_rate_bpm: 70, steps: 120 }, '2026-12-21T15:00:00Z'),
      record(mine, mySource, 'veepoo', 'sample', 'sample:2026-12-20T16:00', { date: '2026-12-20', time: '16:00', heart_rate_bpm: 60 }, '2026-12-20T15:00:00Z'),
      record(theirs, theirSource, 'whoop', 'sleep', 's1', { score_state: 'SCORED', timezone_offset: '+01:00' }, '2026-11-09T22:41:00Z', '2026-11-10T06:32:00Z'),
      record(theirs, theirSource, 'whoop', 'workout', 'w1', { score_state: 'SCORED' }, '2026-11-10T17:00:00Z', '2026-11-10T18:00:00Z'),
    ]));
    ok(await h.from('metrics').insert([
      metric(mine, mySource, 'veepoo', '2026-12-19', 'steps', 0, 'count'),
      metric(mine, mySource, 'veepoo', '2026-12-21', 'steps', 18944, 'count'),
      metric(mine, mySource, 'veepoo', '2026-12-21', 'avg_hr_bpm', 85, 'bpm'),
      metric(mine, mySource, 'veepoo', '2026-12-21', 'energy_kj', 3266.4, 'kJ'),
      metric(theirs, theirSource, 'whoop', '2026-12-21', 'strain', 12, 'score'),
    ]));
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().in('id', [mine, theirs, company]);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it('may read: a personal space of one person only', async () => {
    expect(await store.mayRead(mine)).toBe(true);
    expect(await store.mayRead(company)).toBe(false);
    ok(await admin.from('memberships').insert({ org_id: mine, user_id: users[1]!, role: 'member', display_name: 'Bea' }));
    try {
      expect(await store.mayRead(mine)).toBe(false);
      // And so no tools at all.
      expect((await healthToolsOf({ store }, mine)).specs).toEqual([]);
    } finally {
      ok(await admin.from('memberships').delete().eq('org_id', mine).eq('user_id', users[1]!));
    }
    expect(await store.mayRead(mine)).toBe(true);
  });

  it('sources: its own only, with its device and the days it has', async () => {
    expect(await store.sources(mine)).toEqual([
      { id: mySource, provider: 'veepoo', connected: false, consentedAt: expect.stringMatching(/^2026-12-20T13:00:00/), device: { model: 'H7', firmware: '00.72.01' }, firstDay: '2026-12-19', lastDay: '2026-12-21' },
    ]);
    expect(await store.sources(company)).toEqual([]);
  });

  it('metrics: its own, in the range, by day then metric, only those asked, at most max + 1', async () => {
    expect(await store.metrics(mine, '2026-12-20', '2026-12-31', null, 100)).toEqual([
      { sourceId: mySource, day: '2026-12-21', metric: 'avg_hr_bpm', value: 85, unit: 'bpm' },
      { sourceId: mySource, day: '2026-12-21', metric: 'energy_kj', value: 3266.4, unit: 'kJ' },
      { sourceId: mySource, day: '2026-12-21', metric: 'steps', value: 18944, unit: 'count' },
    ]);
    expect((await store.metrics(mine, '2026-12-01', '2026-12-31', ['steps'], 100)).map((r) => r.day)).toEqual(['2026-12-19', '2026-12-21']);
    expect(await store.metrics(mine, '2026-12-01', '2026-12-31', null, 1)).toHaveLength(2);
  });

  it('events: of one kind, starting in the window, never another space\'s', async () => {
    const sleeps = await store.events(theirs, 'sleep', '2026-11-09T00:00:00.000Z', '2026-11-12T00:00:00.000Z', 100);
    expect(sleeps).toEqual([
      { provider: 'whoop', record: { kind: 'sleep', externalId: 's1', startsAt: expect.stringMatching(/^2026-11-09T22:41:00/), endsAt: expect.stringMatching(/^2026-11-10T06:32:00/), payload: { score_state: 'SCORED', timezone_offset: '+01:00' } } },
    ]);
    expect(await store.events(theirs, 'sleep', '2026-11-10T00:00:00.000Z', '2026-11-12T00:00:00.000Z', 100)).toEqual([]);
    expect(await store.events(mine, 'sleep', '2026-11-01T00:00:00.000Z', '2026-12-31T00:00:00.000Z', 100)).toEqual([]);
  });

  it('kept workouts: only the space\'s own, listed by their local day, and deleted by id', async () => {
    const workouts = supabaseWorkoutStore(admin, supabaseHealthIngestStore(admin));
    const tools = await healthToolsOf({ store, workouts }, mine);
    const saved = await tools.run('health_workout_save', { day: '2026-12-21', start: '16:00', end: '16:10', sport: 'carrera', distance_m: 1500 });
    expect(saved).toMatchObject({ isError: false, content: expect.stringContaining('pulso medio 75') });
    const [kept] = await workouts.kept(mine, '2026-12-21', '2026-12-21', 10);
    expect(kept).toMatchObject({ kind: 'workout', payload: { sport: 'carrera', minutes: 10, steps: 130, distance_m: 1500 } });
    expect(await workouts.kept(mine, '2026-12-22', '2026-12-31', 10)).toEqual([]);
    expect(await workouts.kept(theirs, '2026-12-01', '2026-12-31', 10)).toEqual([]);
    expect((await store.metrics(mine, '2026-12-21', '2026-12-21', ['workout_minutes'], 10)).map((m) => m.value)).toEqual([10]);
    expect(await workouts.remove(theirs, 'workout', kept!.externalId)).toBeNull();
    const gone = await tools.run('health_workout_delete', { id: kept!.externalId });
    expect(gone.isError).toBe(false);
    expect(await store.metrics(mine, '2026-12-21', '2026-12-21', ['workout_minutes'], 10)).toEqual([]);
    // The other tests see the space as it was.
    ok(await admin.schema('health').from('sources').delete().eq('org_id', mine).eq('provider', 'manual'));
  });

  it('samples: the day\'s blocks by time, only time, pulse, steps and distance, never another space\'s', async () => {
    expect(await store.samples(mine, '2026-12-21', 100)).toEqual([
      { sourceId: mySource, time: '16:00', hr: 70, steps: 120, distance: null },
      { sourceId: mySource, time: '16:05', hr: 80, steps: 10, distance: null },
    ]);
    expect(await store.samples(mine, '2026-12-20', 100)).toEqual([{ sourceId: mySource, time: '16:00', hr: 60, steps: null, distance: null }]);
    expect(await store.samples(theirs, '2026-12-21', 100)).toEqual([]);
  });

  it('the tools end to end: another space\'s numbers never come back', async () => {
    const t = await healthToolsOf({ store }, mine);
    const out = await t.run('health_metrics', { from: '2026-12-01', to: '2026-12-31' });
    expect(out.isError).toBe(false);
    expect(out.content).toContain('steps 18944');
    expect(out.content).not.toContain('strain');
  });
});
