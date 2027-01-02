// Usage data to BigQuery (docs/plans/ongoing/usage-data.md). Each Madrid day that has ended goes
// to the dataset `usage` in the environment's own Google Cloud project, read there by
// organisation Ghostaff's agents through its own Google Cloud account («Ghostaff uses Ghostaff»):
//
// - `events`: the day's product_events (a screen visited, a widget answered), the person as a pseudonym;
// - `daily_counts`: one row per organisation and metric, from what the database already holds
//   (members, decisions, messages, runs, visits), never what anyone wrote.
//
// Each day is loaded into its own partition, replacing it, so a day sent twice is still one day.
// The first export goes back to the first organisation (the backfill); a missed night is caught
// up by the next tick. Postgres keeps 90 days of events once they are in BigQuery.

import { type Db, rowAs } from '@ghostaff/shared/services';
import { madridToday } from './generalDigest';

export const USAGE = {
  /** Days exported in one tick at most, so a long backfill spreads over a few minutes' ticks. */
  maxDaysPerTick: 31,
  /** How long product_events keeps an event once its day is in BigQuery. */
  keepEventsDays: 90,
} as const;

export interface UsageCount {
  org_id: string;
  org_name: string;
  org_kind: string;
  metric: string;
  value: number;
}

export interface UsageEventRow {
  at: string;
  org_id: string;
  org_name: string;
  actor: string;
  name: string;
  attrs: Record<string, string>;
}

export interface UsageDay {
  counts: UsageCount[];
  events: UsageEventRow[];
}

export interface UsageStore {
  /** The last day already in BigQuery, or null before the first export. */
  lastExported(): Promise<string | null>;
  /** The first day there is anything to export, or null with no organisation at all. */
  firstDay(): Promise<string | null>;
  day(day: string): Promise<UsageDay>;
  markExported(day: string): Promise<void>;
  /** Deletes events from before this instant; how many went. */
  pruneEvents(before: Date): Promise<number>;
}

export type UsageTable = 'events' | 'daily_counts';

export interface UsageWarehouse {
  /** Replaces one day's partition of a table with these rows (each carries its `day`). */
  load(table: UsageTable, day: string, rows: Record<string, unknown>[]): Promise<void>;
  /** Deletes every row of an organisation, of any day (purge.ts). */
  forget(orgId: string): Promise<void>;
}

export const shiftDay = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);

/** Exports every Madrid day that has ended and isn't in BigQuery yet, oldest first; the days sent. */
export async function exportUsageDue(deps: { store: UsageStore; warehouse: Pick<UsageWarehouse, 'load'>; now?: Date }): Promise<string[]> {
  const now = deps.now ?? new Date();
  const yesterday = shiftDay(madridToday(now), -1);
  const last = await deps.store.lastExported();
  let day = last ? shiftDay(last, 1) : await deps.store.firstDay();
  const sent: string[] = [];
  while (day && day <= yesterday && sent.length < USAGE.maxDaysPerTick) {
    const { counts, events } = await deps.store.day(day);
    // An empty day leaves its partition alone: nothing was ever there to replace.
    if (events.length) await deps.warehouse.load('events', day, events.map((e) => ({ day, ...e, attrs: JSON.stringify(e.attrs) })));
    if (counts.length) await deps.warehouse.load('daily_counts', day, counts.map((c) => ({ day, ...c })));
    // Marked only once both are in: a failure sends the whole day again on the next tick.
    await deps.store.markExported(day);
    sent.push(day);
    day = shiftDay(day, 1);
  }
  if (sent.length) await deps.store.pruneEvents(new Date(now.getTime() - USAGE.keepEventsDays * 86_400_000));
  return sent;
}

export function supabaseUsageStore(admin: Db): UsageStore {
  return {
    async lastExported() {
      const { data, error } = await admin.from('usage_exports').select('day').order('day', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data?.day ?? null;
    },
    async firstDay() {
      const { data, error } = await admin.rpc('usage_first_day');
      if (error) throw error;
      // min() over no organisations is null, though the generator says a date that never is.
      return data ?? null;
    },
    async day(day) {
      const { data, error } = await admin.rpc('usage_day', { target_day: day });
      if (error) throw error;
      const usage = rowAs<UsageDay>()(data);
      if (!usage) throw new Error(`usage_day gave nothing for ${day}`);
      return usage;
    },
    async markExported(day) {
      const { error } = await admin.from('usage_exports').upsert({ day, exported_at: new Date().toISOString() });
      if (error) throw error;
    },
    async pruneEvents(before) {
      const { error, count } = await admin.from('product_events').delete({ count: 'exact' }).lt('at', before.toISOString());
      if (error) throw error;
      return count ?? 0;
    },
  };
}

/** The tables' columns, as BigQuery creates them on the first load. */
export const USAGE_SCHEMAS: Record<UsageTable, { name: string; type: string; mode: 'REQUIRED' | 'NULLABLE' }[]> = {
  events: [
    { name: 'day', type: 'DATE', mode: 'REQUIRED' },
    { name: 'at', type: 'TIMESTAMP', mode: 'REQUIRED' },
    { name: 'org_id', type: 'STRING', mode: 'REQUIRED' },
    { name: 'org_name', type: 'STRING', mode: 'REQUIRED' },
    { name: 'actor', type: 'STRING', mode: 'REQUIRED' },
    { name: 'name', type: 'STRING', mode: 'REQUIRED' },
    { name: 'attrs', type: 'STRING', mode: 'NULLABLE' },
  ],
  daily_counts: [
    { name: 'day', type: 'DATE', mode: 'REQUIRED' },
    { name: 'org_id', type: 'STRING', mode: 'REQUIRED' },
    { name: 'org_name', type: 'STRING', mode: 'REQUIRED' },
    { name: 'org_kind', type: 'STRING', mode: 'REQUIRED' },
    { name: 'metric', type: 'STRING', mode: 'REQUIRED' },
    { name: 'value', type: 'INTEGER', mode: 'REQUIRED' },
  ],
};

export type GoogleHttp = (req: { method: 'GET' | 'POST'; url: string; body?: string; headers?: Record<string, string> }) => Promise<{
  status: number;
  data: unknown;
}>;

interface JobState {
  jobReference?: { jobId?: string };
  status?: { state?: string; errorResult?: { message?: string; reason?: string } };
}

const BOUNDARY = 'ghostaff-usage-load';

/**
 * Loads through BigQuery's load jobs (free, unlike streaming): one multipart upload per day and
 * table, into the partition `<table>$YYYYMMDD`, replacing it, the table made on the first load.
 * Waits for the job and throws BigQuery's own error.
 */
export function bigQueryWarehouse(opts: {
  project: string;
  dataset: string;
  location: string;
  http: GoogleHttp;
  pollMs?: number;
  timeoutMs?: number;
}): UsageWarehouse {
  const { project, dataset, location, http } = opts;
  const pollMs = opts.pollMs ?? 1000;
  const timeoutMs = opts.timeoutMs ?? 120_000;
  return {
    async forget(orgId) {
      for (const table of Object.keys(USAGE_SCHEMAS)) {
        let got = await http({
          method: 'POST',
          url: `https://bigquery.googleapis.com/bigquery/v2/projects/${project}/queries`,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: `delete from \`${project}.${dataset}.${table}\` where org_id = @org`,
            useLegacySql: false,
            parameterMode: 'NAMED',
            queryParameters: [{ name: 'org', parameterType: { type: 'STRING' }, parameterValue: { value: orgId } }],
            location,
            timeoutMs: 60_000,
          }),
        });
        const deadline = Date.now() + timeoutMs;
        for (;;) {
          // No table: nothing was ever sent.
          if (got.status === 404 && /Not found: Table/i.test(JSON.stringify(got.data))) break;
          const data = got.data as { jobComplete?: boolean; jobReference?: { jobId?: string }; errors?: { message?: string }[] };
          if (got.status >= 300 || data.errors?.length) throw new Error(`BigQuery's rows in ${table} could not be deleted: ${got.status} ${JSON.stringify(got.data)}`);
          if (data.jobComplete) break;
          if (Date.now() > deadline) throw new Error(`BigQuery's deletion in ${table} did not finish in ${timeoutMs / 1000}s`);
          await new Promise((r) => setTimeout(r, pollMs));
          got = await http({ method: 'GET', url: `https://bigquery.googleapis.com/bigquery/v2/projects/${project}/queries/${data.jobReference?.jobId}?location=${location}&timeoutMs=10000` });
        }
      }
    },
    async load(table, day, rows) {
      const jobId = `usage_${table}_${day.replaceAll('-', '')}_${Date.now()}`;
      const config = {
        jobReference: { projectId: project, jobId, location },
        configuration: {
          load: {
            destinationTable: { projectId: project, datasetId: dataset, tableId: `${table}$${day.replaceAll('-', '')}` },
            sourceFormat: 'NEWLINE_DELIMITED_JSON',
            writeDisposition: 'WRITE_TRUNCATE',
            createDisposition: 'CREATE_IF_NEEDED',
            schema: { fields: USAGE_SCHEMAS[table] },
            timePartitioning: { type: 'DAY', field: 'day' },
          },
        },
      };
      const body = [
        `--${BOUNDARY}`,
        'Content-Type: application/json; charset=UTF-8',
        '',
        JSON.stringify(config),
        `--${BOUNDARY}`,
        'Content-Type: application/octet-stream',
        '',
        rows.map((r) => JSON.stringify(r)).join('\n'),
        `--${BOUNDARY}--`,
        '',
      ].join('\r\n');
      const started = await http({
        method: 'POST',
        url: `https://bigquery.googleapis.com/upload/bigquery/v2/projects/${project}/jobs?uploadType=multipart`,
        body,
        headers: { 'Content-Type': `multipart/related; boundary=${BOUNDARY}` },
      });
      if (started.status >= 300) throw new Error(`BigQuery refused the load of ${table} ${day}: ${started.status} ${JSON.stringify(started.data)}`);
      let job = started.data as JobState;
      const deadline = Date.now() + timeoutMs;
      while (job.status?.state !== 'DONE') {
        if (Date.now() > deadline) throw new Error(`BigQuery's load of ${table} ${day} did not finish in ${timeoutMs / 1000}s (job ${jobId})`);
        await new Promise((r) => setTimeout(r, pollMs));
        const got = await http({ method: 'GET', url: `https://bigquery.googleapis.com/bigquery/v2/projects/${project}/jobs/${jobId}?location=${location}` });
        if (got.status >= 300) throw new Error(`BigQuery's job ${jobId} could not be read: ${got.status} ${JSON.stringify(got.data)}`);
        job = got.data as JobState;
      }
      const err = job.status?.errorResult;
      if (err) throw new Error(`BigQuery's load of ${table} ${day} failed: ${err.reason ?? ''} ${err.message ?? ''}`.trim());
    },
  };
}
