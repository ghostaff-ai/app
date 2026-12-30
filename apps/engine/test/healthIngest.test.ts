import type { DailyMetric, HealthRecord } from '@ghostaff/shared/health';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { type HealthIngestDeps, type HealthIngestStore, ingestHealth, MAX_INGEST_RECORDS } from '../src/healthIngest';

const ORG = '10000000-0000-4000-8000-000000000001';
const OTHER = '10000000-0000-4000-8000-000000000002';
const NOW = new Date('2026-12-19T12:00:00Z');

interface Row extends HealthRecord {
  orgId: string;
  sourceId: string;
  provider: string;
  updatedAt: string;
}

/** The store in memory, held to the same rules as the database's: a source kept once, records upserted on their key. */
function fakeStore() {
  const sources: { id: string; orgId: string; provider: string; externalUserId: string; consentVersion: string }[] = [];
  const records = new Map<string, Row>();
  const metrics = new Map<string, DailyMetric[]>();
  const replaced: { days: string[]; rows: DailyMetric[] }[] = [];
  const store: HealthIngestStore = {
    async source(orgId, provider, externalUserId, consentVersion) {
      let s = sources.find((x) => x.orgId === orgId && x.provider === provider && x.externalUserId === externalUserId);
      if (!s) {
        s = { id: `src-${sources.length + 1}`, orgId, provider, externalUserId, consentVersion };
        sources.push(s);
      }
      return s.id;
    },
    async upsertRecords(orgId, sourceId, provider, rs, updatedAt) {
      for (const r of rs) records.set(`${sourceId}|${r.kind}|${r.externalId}`, { ...r, orgId, sourceId, provider, updatedAt: updatedAt.toISOString() });
    },
    async dayRecords(sourceId, kinds, days) {
      return [...records.values()]
        .filter((r) => r.sourceId === sourceId && kinds.includes(r.kind) && days.includes(r.payload.date as string))
        .map(({ kind, externalId, startsAt, endsAt, payload }) => ({ kind, externalId, startsAt, endsAt, payload }));
    },
    async replaceDayMetrics(sourceId, days, rows) {
      if (days.length === 0) throw new Error('days must name at least one day');
      if (rows.some((r) => !days.includes(r.day))) throw new Error('a metric is on a day not being replaced');
      replaced.push({ days, rows });
      const kept = (metrics.get(sourceId) ?? []).filter((m) => !days.includes(m.day));
      metrics.set(sourceId, [...kept, ...rows]);
    },
  };
  return { store, sources, records, metrics, replaced };
}

function world(own: string[] = [ORG]) {
  const db = fakeStore();
  const asked: { token: string; orgId: string }[] = [];
  const deps: HealthIngestDeps = {
    store: db.store,
    async isOwnSpace(token, orgId) {
      asked.push({ token, orgId });
      return own.includes(orgId);
    },
    now: () => NOW,
  };
  return { ...db, deps, asked };
}

const sample = (date: string, time: string, fields: Record<string, unknown> = {}) => ({
  kind: 'sample',
  externalId: `sample:${date}T${time}`,
  startsAt: `${date}T${time}:00Z`,
  endsAt: null,
  payload: { date, time, heart_rate_bpm: 62, steps: 120, calories_kcal: 4.1, distance_m: 85, raw: { a: 1 }, ...fields },
});

const sleep = (fields: Record<string, unknown> = {}) => ({
  kind: 'sleep',
  externalId: 'sleep:2026-12-31T00:10',
  startsAt: '2026-12-30T23:10:00Z',
  endsAt: '2026-12-31T06:30:00Z',
  payload: { date: '2026-12-31', time: '07:30', start: '2026-12-31 00:10', end: '2026-12-31 07:30', deep_minutes: 90, light_minutes: 240, rem_minutes: 80, awake_minutes: 30, ...fields },
});

const rr = (date: string, time: string, rrMs: number[], block = 0) => ({
  kind: 'rr',
  externalId: `rr:${date}T${time}`,
  startsAt: null,
  endsAt: null,
  payload: { date, time, block, rr_ms: rrMs, raw: rrMs.map((x) => x / 20) },
});

function body(records: unknown[], over: Record<string, unknown> = {}) {
  return {
    orgId: ORG,
    provider: 'veepoo',
    device: { id: 'AA:BB:CC:DD:EE:FF', model: 'G band', firmware: '1.2.3' },
    consentVersion: 'band-bridge-v1',
    records,
    ...over,
  };
}

describe('POST /health/ingest (healthIngest.ts)', () => {
  it('keeps the records, the device, and the touched days\' metrics, in the caller\'s own space', async () => {
    const w = world();
    const res = await ingestHealth(w.deps, 'jwt-ana', body([sample('2026-12-19', '10:00'), sample('2026-12-19', '10:05', { heart_rate_bpm: 70, steps: 30 }), sample('2026-12-18', '23:55')]));
    expect(res).toEqual({ records: 3, days: ['2026-12-18', '2026-12-19'] });
    expect(w.asked).toEqual([{ token: 'jwt-ana', orgId: ORG }]);
    expect(w.sources).toEqual([{ id: 'src-1', orgId: ORG, provider: 'veepoo', externalUserId: 'AA:BB:CC:DD:EE:FF', consentVersion: 'band-bridge-v1' }]);
    expect(w.records.get('src-1|sample|sample:2026-12-19T10:00')).toMatchObject({
      orgId: ORG,
      provider: 'veepoo',
      startsAt: '2026-12-19T10:00:00Z',
      endsAt: null,
      payload: { date: '2026-12-19', time: '10:00', raw: { a: 1 } },
      updatedAt: NOW.toISOString(),
    });
    expect(w.records.get('src-1|device|device:AA:BB:CC:DD:EE:FF')).toMatchObject({ payload: { model: 'G band', firmware: '1.2.3' }, startsAt: null });
    const day19 = w.metrics.get('src-1')!.filter((m) => m.day === '2026-12-19');
    expect(day19).toEqual(
      expect.arrayContaining([
        { day: '2026-12-19', metric: 'avg_hr_bpm', value: 66, unit: 'bpm' },
        { day: '2026-12-19', metric: 'max_hr_bpm', value: 70, unit: 'bpm' },
        { day: '2026-12-19', metric: 'steps', value: 150, unit: 'count' },
      ]),
    );
    expect(w.metrics.get('src-1')!.find((m) => m.day === '2026-12-18' && m.metric === 'steps')?.value).toBe(120);
  });

  it('recomputes a day from every record it has, not only this call\'s, and leaves other days alone', async () => {
    const w = world();
    await ingestHealth(w.deps, 'jwt', body([sample('2026-12-18', '10:00'), sample('2026-12-19', '10:00')]));
    const day18 = w.metrics.get('src-1')!.filter((m) => m.day === '2026-12-18');
    await ingestHealth(w.deps, 'jwt', body([sample('2026-12-19', '10:05', { steps: 30 })]));
    expect(w.replaced.at(-1)!.days).toEqual(['2026-12-19']);
    expect(w.metrics.get('src-1')!.find((m) => m.day === '2026-12-19' && m.metric === 'steps')?.value).toBe(150);
    expect(w.metrics.get('src-1')!.filter((m) => m.day === '2026-12-18')).toEqual(day18);
  });

  it('is idempotent: a resend keeps the same records and the same numbers', async () => {
    const w = world();
    const b = body([sample('2026-12-19', '10:00'), rr('2026-12-19', '03:12', [980, 1000, 960])]);
    await ingestHealth(w.deps, 'jwt', b);
    const once = { records: [...w.records.keys()], metrics: w.metrics.get('src-1') };
    await ingestHealth(w.deps, 'jwt', b);
    expect([...w.records.keys()]).toEqual(once.records);
    expect(w.records.size).toBe(3);
    expect(w.metrics.get('src-1')).toEqual(once.metrics);
  });

  it('keeps the consent the band was first kept with', async () => {
    const w = world();
    await ingestHealth(w.deps, 'jwt', body([]));
    await ingestHealth(w.deps, 'jwt', body([], { consentVersion: 'band-bridge-v2' }));
    expect(w.sources).toHaveLength(1);
    expect(w.sources[0]!.consentVersion).toBe('band-bridge-v1');
  });

  it('a call with only the device recomputes nothing', async () => {
    const w = world();
    expect(await ingestHealth(w.deps, 'jwt', body([]))).toEqual({ records: 0, days: [] });
    expect(w.replaced).toEqual([]);
    expect([...w.records.keys()]).toEqual(['src-1|device|device:AA:BB:CC:DD:EE:FF']);
  });

  it('the engine\'s device record wins over one in the body', async () => {
    const w = world();
    await ingestHealth(w.deps, 'jwt', body([{ kind: 'device', externalId: 'device:AA:BB:CC:DD:EE:FF', startsAt: null, endsAt: null, payload: { model: 'fake' } }]));
    expect(w.records.get('src-1|device|device:AA:BB:CC:DD:EE:FF')!.payload).toEqual({ model: 'G band', firmware: '1.2.3' });
  });

  it('refuses a space that is not the caller\'s own personal one, and writes nothing', async () => {
    const w = world();
    await expect(ingestHealth(w.deps, 'jwt', body([sample('2026-12-19', '10:00')], { orgId: OTHER }))).rejects.toMatchObject({ status: 403, code: 'not_own_space' });
    expect(w.sources).toEqual([]);
    expect(w.records.size).toBe(0);
  });

  it(`refuses more than ${MAX_INGEST_RECORDS} records with 413`, async () => {
    const w = world();
    const many = Array.from({ length: MAX_INGEST_RECORDS + 1 }, (_, i) => ({ ...sample('2026-12-19', '10:00'), externalId: `s${i}` }));
    await expect(ingestHealth(w.deps, 'jwt', body(many))).rejects.toMatchObject({ status: 413, code: 'too_many_records' });
    const exactly = many.slice(0, MAX_INGEST_RECORDS);
    expect((await ingestHealth(w.deps, 'jwt', body(exactly))).records).toBe(MAX_INGEST_RECORDS);
  });

  const good = sample('2026-12-19', '10:00');
  const cases: [string, unknown][] = [
    ['not an object', 'x'],
    ['orgId not a uuid', body([], { orgId: 'personal-ana' })],
    ['an unknown provider', body([], { provider: 'whoop' })],
    ['no device', body([], { device: undefined })],
    ['a device without an id', body([], { device: { model: 'G', firmware: '1' } })],
    ['a device id too long for its record', body([], { device: { id: 'x'.repeat(194), model: 'G', firmware: '1' } })],
    ['a device without firmware', body([], { device: { id: 'x', model: 'G' } })],
    ['no consent version', body([], { consentVersion: undefined })],
    ['a consent version too long', body([], { consentVersion: 'v'.repeat(41) })],
    ['records not a list', body([], { records: {} })],
    ['a record not an object', body([3])],
    ['an unknown kind', body([{ ...good, kind: 'cycle' }])],
    ['a sleep without its minutes', body([sleep({ rem_minutes: undefined })])],
    ['a sleep that ends before it starts', body([sleep({ start: '2026-12-31 09:00' })])],
    ['a sleep of another day than its end', body([sleep({ date: '2026-12-30' })])],
    ['a sleep with negative minutes', body([sleep({ deep_minutes: -1 })])],
    ['an empty externalId', body([{ ...good, externalId: '' }])],
    ['an externalId over 200 characters', body([{ ...good, externalId: 'x'.repeat(201) }])],
    ['startsAt missing', body([{ ...good, startsAt: undefined }])],
    ['startsAt not a timestamp', body([{ ...good, startsAt: 'yesterday' }])],
    ['a payload that is a list', body([{ ...good, payload: [] }])],
    ['a sample without a date', body([sample('2026-12-19', '10:00', { date: undefined })])],
    ['a sample on a day that does not exist', body([sample('2026-02-30', '10:00')])],
    ['a sample without a minute', body([sample('2026-12-19', '24:00')])],
    ['a sample with a negative number', body([sample('2026-12-19', '10:00', { steps: -1 })])],
    ['a sample with a number as text', body([sample('2026-12-19', '10:00', { heart_rate_bpm: '62' })])],
    ['an rr block without intervals', body([{ ...rr('2026-12-19', '03:00', []), payload: { date: '2026-12-19', time: '03:00', block: 1 } }])],
    ['an rr interval that is not a number', body([{ ...rr('2026-12-19', '03:00', []), payload: { date: '2026-12-19', time: '03:00', block: 1, rr_ms: [1000, null] } }])],
    ['an rr block without its number', body([{ ...rr('2026-12-19', '03:00', [1000]), payload: { date: '2026-12-19', time: '03:00', rr_ms: [1000] } }])],
    ['the same record twice', body([good, good])],
  ];
  it.each(cases)('refuses %s with 400 and writes nothing', async (_, b) => {
    const w = world();
    await expect(ingestHealth(w.deps, 'jwt', b)).rejects.toMatchObject({ status: 400, code: 'bad_request' });
    expect(w.asked).toEqual([]);
    expect(w.records.size).toBe(0);
  });

  it('a sample may leave out a number the band did not give', async () => {
    const w = world();
    await ingestHealth(w.deps, 'jwt', body([{ ...good, payload: { date: '2026-12-19', time: '10:00', steps: 5 } }]));
    expect(w.metrics.get('src-1')).toEqual([{ day: '2026-12-19', metric: 'steps', value: 5, unit: 'count' }]);
  });
});

describe('the route', () => {
  function app(deps?: HealthIngestDeps) {
    return createApp({
      store: {} as never,
      vault: {} as never,
      checks: {} as never,
      // Any JWT-shaped token is Ana's, so only the outside client's claim can refuse it.
      userFromToken: async (t) => (t === 'person' || t.startsWith('h.') ? 'ana' : null),
      chat: {} as never,
      accounts: {} as never,
      actions: {} as never,
      ...(deps ? { healthIngest: deps } : {}),
    });
  }
  const post = (a: ReturnType<typeof app>, token: string, payload: string) =>
    a.request('/health/ingest', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: payload });

  it('takes the person\'s token and answers with the records and days', async () => {
    const w = world();
    const res = await post(app(w.deps), 'person', JSON.stringify(body([sample('2026-12-19', '10:00')])));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ records: 1, days: ['2026-12-19'] });
    expect(w.asked).toEqual([{ token: 'person', orgId: ORG }]);
  });

  it('refuses no token, and an outside client\'s token even when it is the same person\'s', async () => {
    const w = world();
    expect((await post(app(w.deps), 'nobody', '{}')).status).toBe(401);
    const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
    expect((await post(app(w.deps), jwt({ sub: 'ana', client_id: 'claude-code' }), JSON.stringify(body([])))).status).toBe(401);
    expect(w.records.size).toBe(0);
    expect((await post(app(w.deps), jwt({ sub: 'ana' }), JSON.stringify(body([])))).status).toBe(200);
  });

  it('names what is wrong, and refuses a body too big before reading it', async () => {
    const w = world();
    const bad = await post(app(w.deps), 'person', JSON.stringify(body([], { provider: 'fitbit' })));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'bad_request', message: 'provider must be one of veepoo' });
    expect((await post(app(w.deps), 'person', 'not json')).status).toBe(400);
    const big = await post(app(w.deps), 'person', JSON.stringify(body([], { pad: 'x'.repeat(5 * 1024 * 1024) })));
    expect(big.status).toBe(413);
    const forbidden = await post(app(w.deps), 'person', JSON.stringify(body([], { orgId: OTHER })));
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: 'not_own_space' });
  });

  it('is off when not configured', async () => {
    expect((await post(app(), 'person', JSON.stringify(body([])))).status).toBe(503);
  });
});
