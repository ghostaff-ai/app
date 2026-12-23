// The tasks whose agent the tick tells (planWakes.ts, roadmap.md PR 3), on Postgres: only accepted, open tasks given
// to an agent and not told yet, claimed once for that agent, and due again when the task goes to another agent.
// Skipped unless a Postgres is given; CI's database lane gives one (`pnpm test:db` against the local Supabase).

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabasePlanWakeStore } from '../src/planWakes';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('plan tasks to tell their agent, on Postgres', () => {
  let admin: SupabaseClient;
  const run = randomUUID().slice(0, 8);
  const org = randomUUID();
  const dev = randomUUID();
  const mkt = randomUUID();
  let ana = '';
  const ids = { given: randomUUID(), proposal: randomUUID(), done: randomUUID(), person: randomUUID(), told: randomUUID() };

  const row = (id: string, recordId: string, extra: Record<string, unknown> = {}) => ({
    id,
    org_id: org,
    record_id: recordId,
    title: `Tarea ${recordId}`,
    state: 'todo',
    owner_kind: 'agent',
    owner_name: 'desarrollo',
    agent_id: dev,
    proposal: false,
    sha: 'x',
    // One batch carries the same columns in every row (PostgREST), or a missing one is written null.
    notes: null,
    due: null,
    milestone: null,
    origin: null,
    done: null,
    person_id: null,
    agent_told_at: null,
    source_repo: null,
    source_plan: null,
    source_stage: null,
    ...extra,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `plan-wake-${run}@example.test`, email_confirm: true });
    if (u.error) throw u.error;
    ana = u.data.user.id;
    for (const step of [
      () => admin.from('organizations').insert({ id: org, slug: `pw-${run}`, name: 'Acme', kind: 'company', created_by: ana }),
      () => admin.from('memberships').upsert({ org_id: org, user_id: ana, role: 'owner', display_name: 'Ana López' }, { onConflict: 'org_id,user_id' }),
      () =>
        admin.from('agents').insert([
          { id: dev, org_id: org, name: 'Desarrollo', ghost: 'base', department: 'direccion', slug: 'desarrollo' },
          { id: mkt, org_id: org, name: 'Marketing', ghost: 'base', department: 'marketing', slug: 'marketing' },
        ]),
      () => admin.from('plan_milestones').insert({ org_id: org, record_id: 'android', title: 'Android en la tienda', month: '2026-12', sha: 'x' }),
      () =>
        admin.from('plan_tasks').insert([
          row(ids.given, 'build', { state: 'doing', notes: 'Firmar.', due: '2026-12-20', milestone: 'android', origin: { kind: 'app', messageId: null, by: 'Ana López', date: '2026-12-18', card: null } }),
          row(ids.proposal, 'propuesta', { proposal: true }),
          row(ids.done, 'hecha', { state: 'done', done: '2026-12-18' }),
          row(ids.person, 'de-ana', { owner_kind: 'person', owner_name: 'Ana López', agent_id: null, person_id: ana }),
          row(ids.told, 'contada', { agent_told_at: new Date().toISOString() }),
        ]),
    ]) {
      const { error } = await step();
      if (error) throw error;
    }
  });

  afterAll(async () => {
    if (!admin) return;
    await admin.from('organizations').delete().eq('id', org);
    if (ana) await admin.auth.admin.deleteUser(ana);
  });

  const mine = async () => (await supabasePlanWakeStore(admin).due(500)).filter((t) => t.orgId === org);

  it('lists only accepted, open tasks given to an agent and not told, with who gave them', async () => {
    expect(await mine()).toEqual([
      { rowId: ids.given, id: 'build', orgId: org, agentId: dev, title: 'Tarea build', state: 'doing', notes: 'Firmar.', due: '2026-12-20', milestone: 'android', by: 'Ana López', fromCode: false },
    ]);
    const store = supabasePlanWakeStore(admin);
    expect(await store.milestones(org)).toEqual(new Map([['android', 'Android en la tienda']]));
    expect(await store.members(org)).toEqual([{ userId: ana, name: 'Ana López', owner: true }]);
  });

  it('claims a task once, and only for the agent that holds it', async () => {
    const store = supabasePlanWakeStore(admin);
    expect(await store.claim(mkt, [ids.given])).toEqual([]);
    expect(await store.claim(dev, [ids.given, ids.proposal, ids.done, ids.told])).toEqual([ids.given]);
    expect(await store.claim(dev, [ids.given])).toEqual([]);
    expect(await mine()).toEqual([]);
  });

  it('is due again once given to another agent (plan_tasks_agent_changed), not when its file is projected again', async () => {
    // A projection writes every column but agent_told_at (recordStore.ts applyPlan).
    const { agent_told_at: _told, ...projected } = row(ids.given, 'build', { state: 'doing', sha: 'y' });
    const { error: kept } = await admin.from('plan_tasks').upsert(projected, { onConflict: 'org_id,record_id' });
    if (kept) throw kept;
    expect(await mine()).toEqual([]);
    const { error } = await admin.from('plan_tasks').update({ agent_id: mkt, owner_name: 'marketing' }).eq('id', ids.given);
    if (error) throw error;
    expect((await mine()).map((t) => [t.id, t.agentId])).toEqual([['build', mkt]]);
  });

  it('wakes nobody for a mirrored task that is hidden: its source not shown, or its plan neither ready nor ongoing', async () => {
    const mirrored = (recordId: string, stage: string) => row(randomUUID(), recordId, { source_repo: 'ghostaff-ai/app', source_plan: recordId, source_stage: stage });
    // Another organisation showing the same repo shows nothing of this one's.
    const other = randomUUID();
    for (const step of [
      () => admin.from('organizations').insert({ id: other, slug: `pw2-${run}`, name: 'Otra', kind: 'company', created_by: ana }),
      () => admin.from('plan_sources').insert([{ org_id: org, repo: 'ghostaff-ai/app', shown: false }, { org_id: other, repo: 'ghostaff-ai/app', shown: true }]),
      () => admin.from('plan_tasks').insert([mirrored('lista', 'ready'), mirrored('en-curso', 'ongoing'), mirrored('idea', 'ideas'), mirrored('retirada', 'retirado')]),
    ]) {
      const { error } = await step();
      if (error) throw error;
    }
    try {
      // `build` is the plain task the test above left due.
      const due = async () => (await mine()).map((t) => t.id).sort();
      expect(await due()).toEqual(['build']);
      const { error } = await admin.from('plan_sources').update({ shown: true }).eq('org_id', org);
      if (error) throw error;
      expect(await due()).toEqual(['build', 'en-curso', 'lista']);
      expect((await mine()).map((t) => [t.id, t.fromCode]).sort()).toEqual([['build', false], ['en-curso', true], ['lista', true]]);
    } finally {
      await admin.from('organizations').delete().eq('id', other);
    }
  });
});
