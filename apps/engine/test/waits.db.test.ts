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
    await store.set(agent, new Date('2026-12-13T05:00:00Z'), 'Mira la CI', null);
    await store.set(agent, new Date('2026-12-13T06:00:00Z'), 'Mira la beta', null);
    expect(await mine(new Date('2026-12-13T05:59:00Z'))).toEqual([]);
    const due = await mine(new Date('2026-12-13T06:00:00Z'));
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ agentId: agent, note: 'Mira la beta', run: null });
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
    await store.set(agent, new Date('2026-12-13T08:00:00Z'), 'Otra', null);
    await store.restore(w!);
    expect((await mine(new Date('2026-12-13T09:00:00Z'))).map((x) => x.note)).toEqual(['Otra']);
  });

  it('a wait on a run keeps its run, is watched until its time and due after, and a claim and a restore carry the run', async () => {
    const store = supabaseWaitStore(admin);
    const run = { repo: 'ordago-app/ordago-apps', id: 49063713071 };
    await store.set(other, new Date('2026-12-14T10:00:00Z'), 'Mira la release', run);
    const watched = (await store.watched(new Date('2026-12-14T09:00:00Z'), 500)).filter((w) => w.agentId === other);
    expect(watched).toHaveLength(1);
    expect(watched[0]).toMatchObject({ agentId: other, note: 'Mira la release', run });
    expect((await mine(new Date('2026-12-14T09:00:00Z'))).filter((w) => w.agentId === other)).toEqual([]);
    expect((await store.watched(new Date('2026-12-14T10:00:00Z'), 500)).filter((w) => w.agentId === other)).toEqual([]);
    const due = (await mine(new Date('2026-12-14T10:00:00Z'))).filter((w) => w.agentId === other);
    expect(due).toEqual(watched);
    expect(await store.claim(other, due[0]!.at)).toBe(true);
    const { data } = await admin.from('agents').select('wake_at, wake_repo, wake_run').eq('id', other).single();
    expect(data).toEqual({ wake_at: null, wake_repo: null, wake_run: null });
    await store.restore(due[0]!);
    expect((await mine(new Date('2026-12-14T10:00:00Z'))).filter((w) => w.agentId === other)).toEqual(due);
    // A wait on time alone replaces it, run and all.
    await store.set(other, new Date('2026-12-14T11:00:00Z'), 'n', null);
    expect((await mine(new Date('2026-12-14T11:00:00Z'))).filter((w) => w.agentId === other)[0]).toMatchObject({ run: null });
    expect(await store.claim(other, (await mine(new Date('2026-12-14T11:00:00Z'))).find((w) => w.agentId === other)!.at)).toBe(true);
  });

  it('a wait’s run has its repo and its id together, and never without the wait', async () => {
    const at = new Date().toISOString();
    expect((await admin.from('agents').update({ wake_at: at, wake_note: 'n', wake_repo: 'a/b', wake_run: null }).eq('id', other)).error).not.toBeNull();
    expect((await admin.from('agents').update({ wake_at: at, wake_note: 'n', wake_repo: null, wake_run: 1 }).eq('id', other)).error).not.toBeNull();
    expect((await admin.from('agents').update({ wake_at: at, wake_note: 'n', wake_repo: 'a/b', wake_run: 0 }).eq('id', other)).error).not.toBeNull();
    expect((await admin.from('agents').update({ wake_at: null, wake_note: null, wake_repo: 'a/b', wake_run: 1 }).eq('id', other)).error).not.toBeNull();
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
