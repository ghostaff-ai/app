// The agents' waits (waits.ts, agent-wake-ups.md step 2), on Postgres: one per agent, due once its time came,
// claimed once, given back only when no other was set, and the wake runs of the day counted. Skipped unless a
// Postgres is given; CI's database lane gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseWaitStore } from '../src/waits';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('an agent’s wait, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const agent = randomUUID();
  const other = randomUUID();
  let ana = '';

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `ana-wait-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    ana = u.data.user.id;
    const steps = [
      () => admin.from('organizations').insert({ id: org, slug: `o-${run}`, name: 'Acme', kind: 'company', created_by: ana }),
      () =>
        admin.from('agents').insert([
          { id: agent, org_id: org, name: 'Releaser', ghost: 'finanzas', department: 'finanzas' },
          { id: other, org_id: org, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas' },
        ]),
    ];
    for (const step of steps) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    await admin.from('organizations').delete().eq('id', org);
    if (ana) await admin.auth.admin.deleteUser(ana);
  });

  const mine = async (now: Date) => (await supabaseWaitStore(admin).due(now, 500)).filter((w) => w.agentId === agent || w.agentId === other);

  it('keeps one wait per agent, a new one replacing it, due only once its time came', async () => {
    const store = supabaseWaitStore(admin);
    await store.set(agent, new Date('2026-12-13T05:00:00Z'), 'Mira la CI');
    await store.set(agent, new Date('2026-12-13T06:00:00Z'), 'Mira la beta');
    expect(await mine(new Date('2026-12-13T05:59:00Z'))).toEqual([]);
    const due = await mine(new Date('2026-12-13T06:00:00Z'));
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ agentId: agent, note: 'Mira la beta' });
    expect(new Date(due[0]!.at).toISOString()).toBe('2026-12-13T06:00:00.000Z');
  });

  it('claims once with the time it saw, and gives it back only when no other was set meanwhile', async () => {
    const store = supabaseWaitStore(admin);
    const [w] = await mine(new Date('2026-12-13T07:00:00Z'));
    expect(await store.claim(agent, '2026-12-13T05:00:00Z')).toBe(false);
    expect(await store.claim(agent, w!.at)).toBe(true);
    expect(await store.claim(agent, w!.at)).toBe(false);
    expect(await mine(new Date('2026-12-13T07:00:00Z'))).toEqual([]);
    await store.restore(w!);
    expect(await mine(new Date('2026-12-13T07:00:00Z'))).toEqual([w]);
    expect(await store.claim(agent, w!.at)).toBe(true);
    await store.set(agent, new Date('2026-12-13T08:00:00Z'), 'Otra');
    await store.restore(w!);
    expect((await mine(new Date('2026-12-13T09:00:00Z'))).map((x) => x.note)).toEqual(['Otra']);
  });

  it('a wait always has its note, of 2000 characters at most', async () => {
    expect((await admin.from('agents').update({ wake_at: new Date().toISOString(), wake_note: null }).eq('id', other)).error).not.toBeNull();
    expect((await admin.from('agents').update({ wake_at: null, wake_note: 'n' }).eq('id', other)).error).not.toBeNull();
    expect((await admin.from('agents').update({ wake_at: new Date().toISOString(), wake_note: 'x'.repeat(2001) }).eq('id', other)).error).not.toBeNull();
  });

  it('counts the runs a wait started since a time, and only those', async () => {
    const { error } = await admin.from('agent_runs').insert([
      { org_id: org, agent_id: agent, origin: 'wake', state: 'done', nonce_hash: '1'.repeat(64), brief: 'Mira la CI' },
      { org_id: org, agent_id: agent, origin: 'schedule', state: 'done', nonce_hash: '2'.repeat(64) },
    ]);
    expect(error).toBeNull();
    const store = supabaseWaitStore(admin);
    expect(await store.wakeRunsSince(agent, new Date(Date.now() - 3_600_000))).toBe(1);
    expect(await store.wakeRunsSince(agent, new Date(Date.now() + 3_600_000))).toBe(0);
  });
});
