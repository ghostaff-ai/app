// The store of an agent's levels (autonomy.ts) against a real Postgres, skipped unless one is given
// (`pnpm test:db`). It makes its own organisation and agents, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAutonomyStore } from '../src/autonomy';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the levels an owner chose, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const redes = randomUUID();
  const legal = randomUUID();
  const check = (r: { error: unknown }) => {
    if (r.error) throw r.error;
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    check(await admin.from('organizations').insert({ id: orgId, slug: `a${orgId.slice(0, 8)}`, name: 'Autonomía' }));
    check(
      await admin.from('agents').insert([
        { id: redes, org_id: orgId, name: 'Redes', ghost: 'redes', department: 'marketing' },
        { id: legal, org_id: orgId, name: 'Legal', ghost: 'base', department: 'legal' },
      ]),
    );
    check(
      await admin.from('agent_autonomy').insert([
        { org_id: orgId, agent_id: redes, kind: 'tray:piezas', level: 'veto' },
        { org_id: orgId, agent_id: redes, kind: 'decision:abrir-serie', level: 'asks' },
      ]),
    );
  });

  afterAll(async () => {
    check(await admin.from('organizations').delete().eq('id', orgId));
  });

  it('reads one agent\'s levels, and none for one nobody chose for', async () => {
    const store = supabaseAutonomyStore(admin);
    expect(await store.levels(redes)).toEqual([
      { kind: 'decision:abrir-serie', level: 'asks' },
      { kind: 'tray:piezas', level: 'veto' },
    ]);
    expect(await store.levels(legal)).toEqual([]);
  });

  it('throws when it cannot read, so the agent is told to be careful', async () => {
    const wrong = createClient(url!, 'not-a-key', { auth: { persistSession: false } });
    await expect(supabaseAutonomyStore(wrong).levels(redes)).rejects.toBeTruthy();
  });
});
