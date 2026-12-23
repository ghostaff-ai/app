import { describe, expect, it, vi } from 'vitest';
import { bigQueryWarehouse, exportUsageDue, type GoogleHttp, type UsageDay, type UsageStore, type UsageWarehouse } from '../src/usageExport';

function fakeStore(opts: { last: string | null; first: string | null; days?: Record<string, UsageDay> }) {
  const marked: string[] = [];
  const store: UsageStore = {
    lastExported: async () => marked.at(-1) ?? opts.last,
    firstDay: async () => opts.first,
    day: async (d) => opts.days?.[d] ?? { counts: [], events: [] },
    markExported: async (d) => void marked.push(d),
    pruneEvents: vi.fn(async () => 0),
  };
  return { store, marked };
}

const loads: { table: string; day: string; rows: Record<string, unknown>[] }[] = [];
const warehouse: Pick<UsageWarehouse, 'load'> = { load: async (table, day, rows) => void loads.push({ table, day, rows }) };

// 2026-12-10 08:00 in Madrid.
const NOW = new Date('2026-12-10T07:00:00Z');

describe('exporting the days that ended', () => {
  it('sends yesterday once today has begun in Madrid, and not today', async () => {
    loads.length = 0;
    const { store, marked } = fakeStore({
      last: '2026-12-08',
      first: '2026-11-12',
      days: { '2026-12-09': { counts: [{ org_id: 'o', org_name: 'Acme', org_kind: 'company', metric: 'members', value: 2 }], events: [{ at: '2026-12-09T10:00:00Z', org_id: 'o', org_name: 'Acme', actor: 'a', name: 'screen_viewed', attrs: { screen: 'equipo' } }] } },
    });
    expect(await exportUsageDue({ store, warehouse, now: NOW })).toEqual(['2026-12-09']);
    expect(marked).toEqual(['2026-12-09']);
    expect(loads).toEqual([
      { table: 'events', day: '2026-12-09', rows: [{ day: '2026-12-09', at: '2026-12-09T10:00:00Z', org_id: 'o', org_name: 'Acme', actor: 'a', name: 'screen_viewed', attrs: '{"screen":"equipo"}' }] },
      { table: 'daily_counts', day: '2026-12-09', rows: [{ day: '2026-12-09', org_id: 'o', org_name: 'Acme', org_kind: 'company', metric: 'members', value: 2 }] },
    ]);
    expect(store.pruneEvents).toHaveBeenCalledWith(new Date(NOW.getTime() - 90 * 86_400_000));
  });

  it('at 00:30 in Madrid, the day just over is due', async () => {
    const { store } = fakeStore({ last: '2026-12-08', first: '2026-11-12' });
    expect(await exportUsageDue({ store, warehouse, now: new Date('2026-12-09T23:30:00Z') })).toEqual(['2026-12-09']);
  });

  it('does nothing when yesterday is already there', async () => {
    const { store } = fakeStore({ last: '2026-12-09', first: '2026-11-12' });
    expect(await exportUsageDue({ store, warehouse, now: NOW })).toEqual([]);
    expect(store.pruneEvents).not.toHaveBeenCalled();
  });

  it('backfills from the first organisation, at most a month a tick', async () => {
    loads.length = 0;
    const { store } = fakeStore({ last: null, first: '2026-10-01' });
    const sent = await exportUsageDue({ store, warehouse, now: NOW });
    expect(sent).toHaveLength(31);
    expect(sent[0]).toBe('2026-10-01');
    expect(sent[30]).toBe('2026-10-31');
    // Empty days leave BigQuery alone but are still marked done.
    expect(loads).toEqual([]);
    expect(await exportUsageDue({ store, warehouse, now: NOW })).toHaveLength(31);
  });

  it('with no organisation yet, sends nothing', async () => {
    const { store } = fakeStore({ last: null, first: null });
    expect(await exportUsageDue({ store, warehouse, now: NOW })).toEqual([]);
  });

  it('a load that fails leaves the day unmarked, to be sent again', async () => {
    const { store, marked } = fakeStore({ last: '2026-12-08', first: null, days: { '2026-12-09': { counts: [{ org_id: 'o', org_name: 'A', org_kind: 'company', metric: 'members', value: 1 }], events: [] } } });
    const failing: Pick<UsageWarehouse, 'load'> = { load: async () => { throw new Error('BigQuery down'); } };
    await expect(exportUsageDue({ store, warehouse: failing, now: NOW })).rejects.toThrow('BigQuery down');
    expect(marked).toEqual([]);
  });
});

describe('loading into BigQuery', () => {
  it('replaces the day’s partition with the rows, in the EU, and waits for the job', async () => {
    const calls: Parameters<GoogleHttp>[0][] = [];
    const http: GoogleHttp = async (req) => {
      calls.push(req);
      if (req.method === 'POST') return { status: 200, data: { status: { state: 'RUNNING' } } };
      return { status: 200, data: { status: { state: 'DONE' } } };
    };
    await bigQueryWarehouse({ project: 'ghostaff-beta', dataset: 'usage', location: 'EU', http, pollMs: 0 }).load('daily_counts', '2026-12-09', [{ day: '2026-12-09', value: 1 }]);
    expect(calls[0]!.url).toBe('https://bigquery.googleapis.com/upload/bigquery/v2/projects/ghostaff-beta/jobs?uploadType=multipart');
    expect(calls[0]!.headers?.['Content-Type']).toMatch(/^multipart\/related; boundary=/);
    const config = JSON.parse(calls[0]!.body!.split('\r\n')[3]!);
    expect(config.jobReference.location).toBe('EU');
    expect(config.configuration.load).toMatchObject({
      destinationTable: { projectId: 'ghostaff-beta', datasetId: 'usage', tableId: 'daily_counts$20261209' },
      writeDisposition: 'WRITE_TRUNCATE',
      createDisposition: 'CREATE_IF_NEEDED',
      timePartitioning: { type: 'DAY', field: 'day' },
    });
    expect(calls[0]!.body).toContain('{"day":"2026-12-09","value":1}');
    expect(calls[1]!.method).toBe('GET');
    expect(calls[1]!.url).toContain(`/jobs/${config.jobReference.jobId}?location=EU`);
  });

  it('throws BigQuery’s own error', async () => {
    const http: GoogleHttp = async () => ({ status: 200, data: { status: { state: 'DONE', errorResult: { reason: 'invalid', message: 'bad row' } } } });
    await expect(bigQueryWarehouse({ project: 'p', dataset: 'usage', location: 'EU', http }).load('events', '2026-12-09', [{}])).rejects.toThrow('invalid bad row');
  });

  it('throws when BigQuery refuses the upload', async () => {
    const http: GoogleHttp = async () => ({ status: 403, data: { error: { message: 'Access Denied' } } });
    await expect(bigQueryWarehouse({ project: 'p', dataset: 'usage', location: 'EU', http }).load('events', '2026-12-09', [{}])).rejects.toThrow('403');
  });
});
