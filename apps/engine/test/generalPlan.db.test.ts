// The days of General read for the plan (generalPlan.ts, roadmap.md PR 3), on Postgres: a summarised day with
// something said waits once, is claimed once, and is given back only when asked. Skipped unless a Postgres is given;
// CI's database lane gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NOTHING } from '../src/generalDigest';
import { supabaseGeneralPlanStore } from '../src/generalPlan';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('days of General to read for the plan, on Postgres', () => {
  let admin: SupabaseClient;
  const org = randomUUID();

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const step of [
      () => admin.from('organizations').insert({ id: org, slug: `gp-${org.slice(0, 8)}`, name: 'Acme' }),
      () =>
        admin.from('general_digests').insert([
          { org_id: org, day: '2026-12-10', summary: 'Demasiado antiguo.', through_message: randomUUID() },
          { org_id: org, day: '2026-12-16', summary: NOTHING, through_message: randomUUID() },
          { org_id: org, day: '2026-12-17', summary: 'Álvaro sube la ficha mañana.', through_message: randomUUID() },
        ]),
    ]) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', org);
  });

  const mine = async () => (await supabaseGeneralPlanStore(admin).due('2026-12-11', 500)).filter((d) => d.orgId === org);

  it('waits with a day summarised since then with something said, and none other', async () => {
    expect(await mine()).toEqual([{ orgId: org, day: '2026-12-17' }]);
  });

  it('claims the day once; given back, it waits again', async () => {
    const store = supabaseGeneralPlanStore(admin);
    expect(await store.claim(org, '2026-12-17')).toBe(true);
    expect(await store.claim(org, '2026-12-17')).toBe(false);
    expect(await mine()).toEqual([]);
    await store.release(org, '2026-12-17');
    expect(await mine()).toEqual([{ orgId: org, day: '2026-12-17' }]);
  });
});
