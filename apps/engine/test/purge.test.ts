// What an organisation's deletion asks of Google (purge.ts): its secrets, accounts and usage rows found by its whole id,
// never another's whose id starts the same, however Google's own filter matches.

import { describe, expect, it, vi } from 'vitest';
import type { GoogleAuth } from 'google-auth-library';
import { removeCloudAccounts } from '../src/cloudAccounts';
import { slipsBucket } from '../src/purge';
import { bigQueryWarehouse, type GoogleHttp } from '../src/usageExport';
import { MemoryVault, SecretManagerVault } from '../src/vault';

const ORG = '10000000-0000-4000-8000-000000000001';
const OTHER = '10000000-0000-4000-8000-000000000002';

describe('the vault’s names of an organisation', () => {
  it('reads every page and takes only what is exactly its own', async () => {
    const urls: string[] = [];
    const pages = [
      { secrets: [{ name: `projects/1/secrets/org-${ORG}-ai-x` }, { name: `projects/1/secrets/org-${OTHER}-ai-x`, labels: { org_id: OTHER } }], nextPageToken: 'n' },
      { secrets: [{ name: 'projects/1/secrets/renamed', labels: { org_id: ORG } }, { name: `projects/1/secrets/x-org-${ORG}-ai` }, { name: 'projects/1/secrets/engine-app-google' }] },
    ];
    const auth = { getClient: async () => ({ request: async ({ url }: { url: string }) => (urls.push(url), { data: pages[urls.length - 1] }) }) } as unknown as GoogleAuth;
    expect(await new SecretManagerVault(auth, 'p', 'europe-west1').namesOf(ORG)).toEqual([`org-${ORG}-ai-x`, 'renamed']);
    expect(urls[1]).toContain('pageToken=n');
  });

  it('refuses anything but a whole id, which would match them all', async () => {
    const vault = new MemoryVault();
    await vault.put(`org-${ORG}-ai-x`, 'k', {});
    for (const id of ['', '1', ORG.slice(0, 8)]) await expect(vault.namesOf(id)).rejects.toThrow('not an organisation id');
  });
});

describe('its Google Cloud accounts', () => {
  const describe_ = (org: string) => `Ghostaff: one agent of organisation ${org} reaches its Google Cloud as this account.`;
  it('deletes its own and its agents’, on every page, and no other', async () => {
    const calls: string[] = [];
    const removed = await removeCloudAccounts(
      {
        tenantsProject: 't',
        call: async (method, url) => {
          calls.push(`${method} ${url.split('/').pop()}`);
          if (method === 'DELETE') return { status: url.includes('gone@') ? 404 : 200, data: {} };
          return url.includes('pageToken')
            ? { status: 200, data: { accounts: [{ email: 'gone@t', displayName: 'Ghostaff agent y', description: describe_(ORG) }, { email: 'founder@t' }] } }
            : { status: 200, data: { accounts: [{ email: 'org@t', displayName: `Ghostaff org ${ORG}` }, { email: 'other@t', displayName: `Ghostaff org ${OTHER}` }, { email: 'agt@t', displayName: 'Ghostaff agent x', description: describe_(OTHER) }], nextPageToken: 'n' } };
        },
      },
      ORG,
    );
    expect(removed).toBe(2);
    expect(calls.filter((c) => c.startsWith('DELETE'))).toEqual(['DELETE org@t', 'DELETE gone@t']);
  });

  it('fails when they can’t be listed or deleted, so the row stays and it is tried again', async () => {
    await expect(removeCloudAccounts({ tenantsProject: 't', call: async () => ({ status: 403, data: {} }) }, ORG)).rejects.toThrow('403');
  });
});

describe('its usage rows', () => {
  const warehouse = (http: GoogleHttp) => bigQueryWarehouse({ project: 'p', dataset: 'usage', location: 'EU', http, pollMs: 0 });
  it('deletes them from every table by its id, as a parameter, waiting for each', async () => {
    const queries: { query: string; queryParameters: unknown }[] = [];
    let polls = 0;
    await warehouse(async ({ method, body }) => {
      if (method === 'GET') return (polls++, { status: 200, data: { jobComplete: true } });
      queries.push(JSON.parse(body!));
      return { status: 200, data: { jobComplete: queries.length > 1, jobReference: { jobId: 'j' } } };
    }).forget(ORG);
    expect(queries.map((q) => q.query)).toEqual(['delete from `p.usage.events` where org_id = @org', 'delete from `p.usage.daily_counts` where org_id = @org']);
    expect(queries[0]!.queryParameters).toEqual([{ name: 'org', parameterType: { type: 'STRING' }, parameterValue: { value: ORG } }]);
    expect(polls).toBe(1);
  });

  it('takes a table that was never made for empty, and any other refusal for a failure', async () => {
    const missing = (what: string): GoogleHttp => async () => ({ status: 404, data: { error: { message: `Not found: ${what} p.usage` } } });
    await expect(warehouse(missing('Table')).forget(ORG)).resolves.toBeUndefined();
    await expect(warehouse(missing('Dataset')).forget(ORG)).rejects.toThrow('404');
    await expect(warehouse(async () => ({ status: 403, data: {} })).forget(ORG)).rejects.toThrow('403');
  });
});

describe('the slip outside the database', () => {
  it('holds ids and the moment, never overwrites another, and stops the deletion when it can’t be kept', async () => {
    const http = vi.fn(async (_: { method: 'POST'; url: string; body: string; headers: Record<string, string> }) => ({ status: 200 }));
    const slips = slipsBucket({ bucket: 'b', http, now: () => new Date('2026-12-23T10:00:00Z') });
    const keep = slips.organisation;
    await keep({ id: 's', orgId: ORG });
    expect(http.mock.calls[0]![0].url).toContain(`name=organisations%2F${ORG}%2F${Date.parse('2026-12-23T10:00:00Z')}.json`);
    expect(JSON.parse(http.mock.calls[0]![0].body)).toEqual({ slip: 's', orgId: ORG, deletedFrom: '2026-12-23T10:00:00.000Z' });
    await slips.account(OTHER);
    expect(http.mock.calls[1]![0].url).toContain(`name=accounts%2F${OTHER}%2F`);
    expect(JSON.parse(http.mock.calls[1]![0].body)).toEqual({ person: OTHER, deletedFrom: '2026-12-23T10:00:00.000Z' });
    http.mockResolvedValueOnce({ status: 403 });
    await expect(keep({ id: 's', orgId: ORG })).rejects.toThrow('403');
  });
});
