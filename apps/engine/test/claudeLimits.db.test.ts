// The store behind reading a Claude subscription's limits (claudeLimits.ts) against a real Postgres, skipped
// unless one is given; CI's database lane gives one. Against the local Supabase (`pnpm db:start`): `pnpm test:db`.
//
// It makes its own organisations and accounts, and removes them after.

import { randomUUID } from 'node:crypto';
import { limitsFromRow } from '@ghostaff/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseLimitsStore } from '../src/claudeLimits';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('a Claude subscription’s limits, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const otherOrg = randomUUID();
  const claude = randomUUID();
  const apiKey = randomUUID();

  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    check(await admin.from('organizations').insert([
      { id: orgId, slug: `l${orgId.slice(0, 8)}`, name: 'Límites' },
      { id: otherOrg, slug: `l${otherOrg.slice(0, 8)}`, name: 'Otra' },
    ]));
    const base = { org_id: orgId, kind: 'ai', connected_by_name: 'Ana', for_agents: true };
    check(await admin.from('connections').insert([
      { id: claude, provider: 'claude', method: 'subscription', hint: 'sub', position: 1, ...base },
      { id: apiKey, provider: 'anthropic', method: 'api_key', hint: 'key', position: 2, ...base },
    ]));
  });

  afterAll(async () => {
    await admin.from('organizations').delete().in('id', [orgId, otherOrg]);
  });

  it('finds only the organisation’s Claude subscription, and keeps the limits saved on it', async () => {
    const store = supabaseLimitsStore(admin);
    expect(await store.claudeAccount(orgId, claude)).toEqual({ limits: {} });
    expect(await store.claudeAccount(orgId, apiKey)).toBeNull();
    expect(await store.claudeAccount(otherOrg, claude)).toBeNull();

    const limits = {
      fiveHour: { utilization: 0.1, resetsAt: '2026-12-19T15:00:00.000Z', status: 'allowed' },
      sevenDay: { utilization: 0.4, resetsAt: '2026-12-24T06:00:00.000Z', status: 'allowed' },
      readAt: '2026-12-19T10:00:00.000Z',
    };
    await store.saveLimits(orgId, claude, limits);
    expect(await store.claudeAccount(orgId, claude)).toEqual({ limits });
    const row = check(await admin.from('connections').select('limits').eq('id', claude).single()) as { limits: unknown };
    expect(limitsFromRow(row.limits)).toEqual(limits);

    // Another organisation's id never reaches the row.
    await store.saveLimits(otherOrg, claude, { readAt: '2027-01-01T00:00:00.000Z' });
    expect((await store.claudeAccount(orgId, claude))?.limits.readAt).toBe(limits.readAt);
  });
});
