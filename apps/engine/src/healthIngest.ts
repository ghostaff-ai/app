// A band's records sent by its person's own bridge app (docs/plans/ongoing/band-bridge.md): POST /health/ingest,
// with the person's Bearer. Jaime's Veepoo band has no cloud: the bridge reads it over Bluetooth and posts here.
//
// Only into the caller's own personal space (health.is_own_space, asked as the person, so the rule lives once, in
// the database). The band is one source, `(space, provider, device id)`, made with the body's consent the first time
// and kept as it is after that. The records are upserted (the bridge may resend), the device's model and firmware
// go in one record of kind `device`, and the daily metrics are recomputed, by `veepooDailyMetrics`, for the days the
// call touched only: an RR block arrives every minute, so a source's whole history is never reloaded.
//
// Two calls for the same day at once may finish in the other order and leave the day computed without the later
// call's records, until the next call touching that day recomputes it. The bridge posts one batch at a time.

import type { SupabaseClient } from '@supabase/supabase-js';
import { type DailyMetric, type HealthRecord, veepooDailyMetrics, veepooSleep } from '@ghostaff/shared/health';
import { Refusal } from './connections';
import { log } from './log';
import type { AsPerson } from './settings';

/** A body's size: 2,000 records of a few hundred bytes each, with room for the maker's raw fields. */
export const MAX_INGEST_BYTES = 4 * 1024 * 1024;
export const MAX_INGEST_RECORDS = 2000;

const PROVIDERS = ['veepoo'] as const;
type Provider = (typeof PROVIDERS)[number];
const KINDS = ['sample', 'rr', 'sleep', 'device'] as const;
type IngestKind = (typeof KINDS)[number];
/** The kinds that carry a day, and so the days whose metrics a call recomputes. */
const DAY_KINDS: readonly IngestKind[] = ['sample', 'rr', 'sleep'];
/** What a band's day is worked out from: its own records, and when its person said they were awake (healthTraining.ts). */
export const METRIC_KINDS: readonly HealthRecord['kind'][] = [...DAY_KINDS, 'awake'];

const SAMPLE_NUMBERS = ['heart_rate_bpm', 'steps', 'calories_kcal', 'distance_m'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_PREFIX = 'device:';

export interface IngestBody {
  orgId: string;
  provider: Provider;
  device: { id: string; model: string; firmware: string };
  consentVersion: string;
  records: HealthRecord[];
}

export interface HealthIngestStore {
  /** The band's source in the space: made with this consent the first time, an existing one kept as it is. Its id. */
  source(orgId: string, provider: string, externalUserId: string, consentVersion: string): Promise<string>;
  /** Upserted on (source, kind, external id), with `updatedAt`. */
  upsertRecords(orgId: string, sourceId: string, provider: string, records: HealthRecord[], updatedAt: Date): Promise<void>;
  /** The source's records of these kinds whose `payload.date` is one of these days. */
  dayRecords(sourceId: string, kinds: readonly string[], days: string[]): Promise<HealthRecord[]>;
  /** The source's metrics on these days replaced by these, in one transaction (health.replace_day_metrics). */
  replaceDayMetrics(sourceId: string, days: string[], rows: DailyMetric[]): Promise<void>;
}

export interface HealthIngestDeps {
  store: HealthIngestStore;
  /** Whether the space is the caller's own personal one, asked as the caller (health.is_own_space). */
  isOwnSpace(accessToken: string, orgId: string): Promise<boolean>;
  now?: () => Date;
}

const bad = (message: string) => new Refusal(400, 'bad_request', message);

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function text(v: unknown, field: string, max: number): string {
  if (typeof v !== 'string' || v.length < 1 || v.length > max) throw bad(`${field} must be text of 1 to ${max} characters`);
  return v;
}

function timestampOrNull(v: unknown, field: string): string | null {
  if (v === null) return null;
  if (typeof v === 'string' && !Number.isNaN(Date.parse(v))) return v;
  throw bad(`${field} must be a timestamp or null`);
}

function isCalendarDay(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseRecord(raw: unknown, i: number): HealthRecord {
  const at = `records[${i}]`;
  if (!isObject(raw)) throw bad(`${at} must be an object`);
  if (!KINDS.includes(raw.kind as IngestKind)) throw bad(`${at}.kind must be one of ${KINDS.join(', ')}`);
  const kind = raw.kind as IngestKind;
  const externalId = text(raw.externalId, `${at}.externalId`, 200);
  const startsAt = timestampOrNull(raw.startsAt, `${at}.startsAt`);
  const endsAt = timestampOrNull(raw.endsAt, `${at}.endsAt`);
  const payload = raw.payload;
  if (!isObject(payload)) throw bad(`${at}.payload must be an object`);
  if (DAY_KINDS.includes(kind)) {
    if (!isCalendarDay(payload.date)) throw bad(`${at}.payload.date must be the band's day, YYYY-MM-DD`);
    if (typeof payload.time !== 'string' || !TIME.test(payload.time)) throw bad(`${at}.payload.time must be the band's minute, HH:MM`);
  }
  if (kind === 'sample') {
    for (const field of SAMPLE_NUMBERS) {
      const v = payload[field];
      if (v !== undefined && !(isNumber(v) && v >= 0)) throw bad(`${at}.payload.${field} must be a number of 0 or more when given`);
    }
  }
  if (kind === 'rr') {
    if (!Number.isInteger(payload.block) || (payload.block as number) < 0) throw bad(`${at}.payload.block must be a whole number of 0 or more`);
    if (!Array.isArray(payload.rr_ms) || !payload.rr_ms.every(isNumber)) throw bad(`${at}.payload.rr_ms must be a list of numbers`);
  }
  const record: HealthRecord = { kind, externalId, startsAt, endsAt, payload };
  if (kind === 'sleep') {
    const sleep = veepooSleep(record);
    if (!sleep) throw bad(`${at}.payload must have start and end (YYYY-MM-DD HH:MM, end after start) and deep_minutes, light_minutes, rem_minutes and awake_minutes`);
    if ([sleep.deep, sleep.light, sleep.rem, sleep.awake].some((m) => m < 0)) throw bad(`${at}.payload's minutes must be 0 or more`);
    if (payload.date !== sleep.end.slice(0, 10) || payload.time !== sleep.end.slice(11)) throw bad(`${at}.payload.date and time must be its end's`);
  }
  return record;
}

/** The body, checked whole before anything is read or written: every problem is a 400 naming its field, too many records a 413. */
export function parseIngestBody(body: unknown): IngestBody {
  if (!isObject(body)) throw bad('the body must be a JSON object');
  if (typeof body.orgId !== 'string' || !UUID.test(body.orgId)) throw bad('orgId must be a uuid');
  if (!PROVIDERS.includes(body.provider as Provider)) throw bad(`provider must be one of ${PROVIDERS.join(', ')}`);
  if (!isObject(body.device)) throw bad('device must be an object');
  // The device record's id is `device:<id>`, and an external id holds 200 characters.
  const device = {
    id: text(body.device.id, 'device.id', 200 - DEVICE_PREFIX.length),
    model: text(body.device.model, 'device.model', 200),
    firmware: text(body.device.firmware, 'device.firmware', 200),
  };
  const consentVersion = text(body.consentVersion, 'consentVersion', 40);
  if (!Array.isArray(body.records)) throw bad('records must be a list');
  if (body.records.length > MAX_INGEST_RECORDS) throw new Refusal(413, 'too_many_records', `at most ${MAX_INGEST_RECORDS} records a call`);
  const records = body.records.map(parseRecord);
  const seen = new Set<string>();
  for (const r of records) {
    const key = `${r.kind}\u0000${r.externalId}`;
    if (seen.has(key)) throw bad(`records has ${r.kind} ${r.externalId} twice`);
    seen.add(key);
  }
  return { orgId: body.orgId, provider: body.provider as Provider, device, consentVersion, records };
}

/** POST /health/ingest: the records kept, and the days whose metrics were recomputed. */
export async function ingestHealth(deps: HealthIngestDeps, accessToken: string, body: unknown): Promise<{ records: number; days: string[] }> {
  const input = parseIngestBody(body);
  // A space that isn't there reads the same as someone else's.
  if (!(await deps.isOwnSpace(accessToken, input.orgId))) throw new Refusal(403, 'not_own_space', 'health data goes only into your own personal space');

  const { store } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const sourceId = await store.source(input.orgId, input.provider, input.device.id, input.consentVersion);
  await store.upsertRecords(input.orgId, sourceId, input.provider, input.records, now);
  // After the body's records, so the engine's own device record is the one kept.
  const device: HealthRecord = {
    kind: 'device',
    externalId: `${DEVICE_PREFIX}${input.device.id}`,
    startsAt: null,
    endsAt: null,
    payload: { model: input.device.model, firmware: input.device.firmware },
  };
  await store.upsertRecords(input.orgId, sourceId, input.provider, [device], now);

  const days = [...new Set(input.records.filter((r) => DAY_KINDS.includes(r.kind as IngestKind)).map((r) => r.payload.date as string))].sort();
  if (days.length > 0) {
    const metrics = veepooDailyMetrics(await store.dayRecords(sourceId, METRIC_KINDS, days));
    await store.replaceDayMetrics(sourceId, days, metrics);
  }
  log.info('engine.health.ingest.succeeded', { orgId: input.orgId, records: input.records.length, days: days.length });
  return { records: input.records.length, days };
}

const BATCH = 500;
const PAGE = 1000;

interface StoredRecord {
  kind: HealthRecord['kind'];
  external_id: string;
  starts_at: string | null;
  ends_at: string | null;
  payload: Record<string, unknown>;
}

/** The store over Supabase, as the engine (service role). */
export function supabaseHealthIngestStore(admin: SupabaseClient): HealthIngestStore {
  const health = () => admin.schema('health');
  return {
    async source(orgId, provider, externalUserId, consentVersion) {
      // ignoreDuplicates never rewrites a source already there, so its first consent is kept.
      const kept = await health().from('sources').upsert(
        { org_id: orgId, provider, external_user_id: externalUserId, connection_id: null, consented_at: new Date().toISOString(), consent_version: consentVersion },
        { onConflict: 'org_id,provider,external_user_id', ignoreDuplicates: true },
      );
      if (kept.error) throw kept.error;
      const { data, error } = await health()
        .from('sources')
        .select('id')
        .eq('org_id', orgId)
        .eq('provider', provider)
        .eq('external_user_id', externalUserId)
        .single<{ id: string }>();
      if (error) throw error;
      return data.id;
    },
    async upsertRecords(orgId, sourceId, provider, records, updatedAt) {
      const rows = records.map((r) => ({
        org_id: orgId,
        source_id: sourceId,
        provider,
        kind: r.kind,
        external_id: r.externalId,
        starts_at: r.startsAt,
        ends_at: r.endsAt,
        payload: r.payload,
        updated_at: updatedAt.toISOString(),
      }));
      for (let i = 0; i < rows.length; i += BATCH) {
        const { error } = await health().from('records').upsert(rows.slice(i, i + BATCH), { onConflict: 'source_id,kind,external_id' });
        if (error) throw error;
      }
    },
    async dayRecords(sourceId, kinds, days) {
      const out: HealthRecord[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await health()
          .from('records')
          .select('kind, external_id, starts_at, ends_at, payload')
          .eq('source_id', sourceId)
          .in('kind', [...kinds])
          .in('payload->>date', days)
          .order('id')
          .range(from, from + PAGE - 1)
          .returns<StoredRecord[]>();
        if (error) throw error;
        const rows = data ?? [];
        out.push(...rows.map((r) => ({ kind: r.kind, externalId: r.external_id, startsAt: r.starts_at, endsAt: r.ends_at, payload: r.payload })));
        if (rows.length < PAGE) return out;
      }
    },
    async replaceDayMetrics(sourceId, days, rows) {
      const { error } = await health().rpc('replace_day_metrics', { target_source: sourceId, days, rows });
      if (error) throw error;
    },
  };
}

/** health.is_own_space, asked as the person behind the token. */
export function ownSpaceAsPerson(asPerson: AsPerson): HealthIngestDeps['isOwnSpace'] {
  return async (accessToken, orgId) => {
    const { data, error } = await asPerson(accessToken).schema('health').rpc('is_own_space', { target_org: orgId });
    if (error) throw error;
    return data === true;
  };
}
