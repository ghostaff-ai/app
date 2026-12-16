// The emulators' machines (emulators.ts) on Postgres: who gets one, how its day is counted, and what the tick reads.
// Skipped unless a Postgres is given; CI's database lane gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMULATOR, supabaseEmulatorStore } from '../src/emulators';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('emulator machines, on Postgres', () => {
  let admin: SupabaseClient;
  const tag = randomUUID().slice(0, 8);
  const org = randomUUID();
  const may = randomUUID();
  const mayNot = randomUUID();
  const run = randomUUID();
  const refused = randomUUID();

  const must = async (step: PromiseLike<{ error: unknown }>) => {
    const { error } = await step;
    if (error) throw error;
  };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    await must(admin.from('organizations').insert({ id: org, slug: `o-${tag}`, name: 'Acme', kind: 'company' }));
    await must(
      admin.from('agents').insert([
        { id: may, org_id: org, name: 'Releaser', ghost: 'base', department: 'direccion', emulator: true },
        { id: mayNot, org_id: org, name: 'Legal', ghost: 'base', department: 'direccion', emulator: false },
      ]),
    );
    await must(
      admin.from('agent_runs').insert([
        { id: run, org_id: org, agent_id: may, origin: 'schedule', state: 'running' },
        { id: refused, org_id: org, agent_id: mayNot, origin: 'schedule', state: 'running' },
      ]),
    );
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', org);
  });

  const mine = async () => (await supabaseEmulatorStore(admin).open()).filter((m) => m.runId === run);

  it('refuses, as the engine answers it, an agent without one, a second one, and a day already spent', async () => {
    const store = supabaseEmulatorStore(admin);
    await expect(store.take(refused)).rejects.toMatchObject({ status: 403, code: 'not_allowed' });

    const m = await store.take(run);
    expect(m).toMatchObject({ runId: run, maxSeconds: EMULATOR.maxSeconds });
    await expect(store.take(run)).rejects.toMatchObject({ status: 409, code: 'already_taken' });
    expect(await store.openOf(run)).toEqual([m.id]);

    await store.end(m.id, new Date());
    expect(await store.openOf(run)).toEqual([]);
    // With no time left in its day.
    const { data, error } = await admin.rpc('take_emulator', { target_run: run, longest_seconds: EMULATOR.maxSeconds, day_seconds: 0 });
    expect(data).toBeNull();
    expect(error?.message).toBe('emulator_day_spent');
  });

  it('two asked for at once by one run give one machine', async () => {
    const store = supabaseEmulatorStore(admin);
    const got = await Promise.allSettled([store.take(run), store.take(run)]);
    expect(got.map((g) => g.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await mine()).toHaveLength(1);
  });

  it('is read by the tick with when its run last renewed it and whether that run still goes', async () => {
    const store = supabaseEmulatorStore(admin);
    const at = new Date(Date.now() + 60_000);
    expect(await store.renew(run, at)).toBe(true);
    const [m] = await mine();
    expect(new Date(m!.renewedAt).getTime()).toBe(at.getTime());
    expect(m!.running).toBe(true);

    await must(admin.from('agent_runs').update({ resume_at: at.toISOString() }).eq('id', run));
    expect((await mine())[0]!.running).toBe(false);
    // Paused, it gets no other either.
    await store.end(m!.id, new Date());
    await expect(store.take(run)).rejects.toMatchObject({ status: 403 });
    expect(await store.renew(run, at)).toBe(false);
    expect(await mine()).toEqual([]);
  });
});
