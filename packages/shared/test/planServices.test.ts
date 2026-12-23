import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  answerPlanProposals,
  createPlanMilestone,
  createPlanTask,
  deletePlanTask,
  importTrelloToPlan,
  listPlan,
  updatePlanMilestone,
  updatePlanTask,
} from '../src/services';

// The plan's services (docs/decisions/roadmap.md, PR 1): read from the two tables, every change through the engine.

const TASK = {
  record_id: 'build',
  title: 'Build',
  state: 'doing',
  owner_kind: 'agent',
  owner_name: 'desarrollo',
  agent_id: 'a-1',
  person_id: null,
  milestone: 'android',
  due: '2026-12-20',
  notes: null,
  proposal: false,
  proposed_by: 'Dirección',
  doubt: null,
  origin: { kind: 'audio', messageId: 'm-1', by: 'Álvaro', date: '2026-12-17', card: null },
  created: '2026-12-18',
  done: null,
  agent_told_at: null,
  updated_at: '2026-12-18T10:00:00Z',
  source_repo: null,
  source_plan: null,
  source_stage: null,
};

/** A task's row as the engine mirrors it from a plan of `repo`. */
const mirrored = (record_id: string, repo: string, source_stage: string, state = 'doing') => ({ ...TASK, record_id, state, source_repo: repo, source_plan: record_id, source_stage });

const MILESTONE = {
  record_id: 'android',
  title: 'Android en la tienda',
  month: '2026-12',
  due: null,
  explanation: null,
  closed: false,
  note: 'Va bien.',
  proposal: false,
  proposed_by: null,
  doubt: null,
  origin: { kind: 'correo' },
  updated_at: '2026-12-18T10:00:00Z',
};

/** A client whose tables answer these rows, a page at a time, and that records what it was asked and filtered by. */
function client(tables: Record<string, unknown[]>) {
  const asked: Array<{ table: string; where: Record<string, unknown>; range: [number, number] }> = [];
  const c = {
    from(table: string) {
      const q = {
        where: {} as Record<string, unknown>,
        select: () => q,
        eq: (col: string, v: unknown) => ((q.where[col] = v), q),
        order: () => q,
        range: (from: number, to: number) => {
          asked.push({ table, where: q.where, range: [from, to] });
          const rows = (tables[table] ?? []).slice(from, to + 1);
          return { returns: async () => ({ data: rows, error: null }) };
        },
      };
      return q;
    },
  };
  return { c: c as unknown as SupabaseClient, asked };
}

describe('listPlan', () => {
  it('reads both tables of the organisation into the app’s words', async () => {
    const { c, asked } = client({ plan_milestones: [MILESTONE], plan_tasks: [TASK, { ...TASK, record_id: 'ficha', owner_kind: 'person', owner_name: 'Beto', agent_id: null, person_id: 'u-2', origin: null }] });
    const plan = await listPlan(c, 'org-1');
    // The tasks that are seen, by the database's rule (`mirror_shown`): the engine's service role passes over the
    // row-level security that holds a member to it. plan.db.test.ts and plan_sources.test.sql hold the rule.
    expect(asked.map(({ table, where }) => ({ table, where }))).toEqual([
      { table: 'plan_milestones', where: { org_id: 'org-1' } },
      { table: 'plan_tasks', where: { org_id: 'org-1', mirror_shown: true } },
    ]);
    expect(plan.milestones).toEqual([
      { id: 'android', title: 'Android en la tienda', month: '2026-12', due: null, explanation: null, closed: false, note: 'Va bien.', proposal: false, proposedBy: null, doubt: null, origin: null, updatedAt: '2026-12-18T10:00:00Z' },
    ]);
    expect(plan.tasks[0]).toEqual({
      id: 'build',
      title: 'Build',
      state: 'doing',
      owner: { kind: 'agent', agentId: 'a-1', slug: 'desarrollo' },
      milestone: 'android',
      due: '2026-12-20',
      notes: null,
      proposal: false,
      proposedBy: 'Dirección',
      doubt: null,
      origin: { kind: 'audio', messageId: 'm-1', by: 'Álvaro', date: '2026-12-17', card: null },
      created: '2026-12-18',
      done: null,
      agentToldAt: null,
      source: null,
      updatedAt: '2026-12-18T10:00:00Z',
    });
    expect(plan.tasks[1]!.owner).toEqual({ kind: 'person', userId: 'u-2', name: 'Beto' });
  });

  it('leaves out a task in a state this build doesn’t know, and reads an origin it doesn’t know as none', async () => {
    const { c } = client({ plan_milestones: [MILESTONE], plan_tasks: [TASK, { ...TASK, record_id: 'x', state: 'bloqueada' }] });
    const plan = await listPlan(c, 'org-1');
    expect(plan.tasks.map((t) => t.id)).toEqual(['build']);
    expect(plan.milestones[0]!.origin).toBeNull();
  });

  it('leaves out a mirrored task in a stage this build doesn’t know', async () => {
    const { c } = client({ plan_milestones: [], plan_tasks: [mirrored('x', 'o/shown', 'aparcado', 'done'), mirrored('y', 'o/shown', 'ongoing')] });
    expect((await listPlan(c, 'org-1')).tasks.map((t) => [t.id, t.source])).toEqual([['y', { repo: 'o/shown', plan: 'y', stage: 'ongoing' }]]);
  });

  it('reads past PostgREST’s 1,000 rows, a page at a time', async () => {
    const full = client({ plan_milestones: [], plan_tasks: Array.from({ length: 1001 }, (_, i) => ({ ...TASK, record_id: `t-${i}` })) });
    expect((await listPlan(full.c, 'org-1')).tasks).toHaveLength(1001);
    expect(full.asked.filter((a) => a.table === 'plan_tasks').map((a) => a.range)).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });
});

describe('the plan’s calls to the engine', () => {
  afterEach(() => vi.unstubAllGlobals());

  const engine = { url: 'https://engine.test/', token: async () => 'tok' };
  const sent = () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ id: 'ficha', proposed: 3, already: 1 }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    return () => fetch.mock.calls.map(([url, init]) => [init.method, url, init.body ?? null]);
  };

  it('sends each change to its route, with its body', async () => {
    const calls = sent();
    expect(await createPlanTask(engine, 'o 1', { title: 'Ficha', owner: { kind: 'agent', agentId: 'a-1' } })).toEqual({ id: 'ficha', proposed: 3, already: 1 });
    await updatePlanTask(engine, 'o 1', 'ficha', { state: 'doing', due: null });
    await deletePlanTask(engine, 'o 1', 'ficha');
    await answerPlanProposals(engine, 'o 1', { accept: [{ id: 'a', milestone: 'android' }], discard: ['b'] });
    await createPlanMilestone(engine, 'o 1', { title: 'Android', month: '2026-12' });
    await updatePlanMilestone(engine, 'o 1', 'android', { closed: true });
    expect(await importTrelloToPlan(engine, 'o 1', '{"lists":[],"cards":[]}')).toEqual({ id: 'ficha', proposed: 3, already: 1 });
    expect(calls()).toEqual([
      ['POST', 'https://engine.test/orgs/o%201/plan/tasks', '{"title":"Ficha","owner":{"kind":"agent","agentId":"a-1"}}'],
      ['PATCH', 'https://engine.test/orgs/o%201/plan/tasks/ficha', '{"state":"doing","due":null}'],
      ['DELETE', 'https://engine.test/orgs/o%201/plan/tasks/ficha', null],
      ['POST', 'https://engine.test/orgs/o%201/plan/proposals', '{"accept":[{"id":"a","milestone":"android"}],"discard":["b"]}'],
      ['POST', 'https://engine.test/orgs/o%201/plan/milestones', '{"title":"Android","month":"2026-12"}'],
      ['PATCH', 'https://engine.test/orgs/o%201/plan/milestones/android', '{"closed":true}'],
      ['POST', 'https://engine.test/orgs/o%201/plan/trello', '{"lists":[],"cards":[]}'],
    ]);
  });

  it('says why when the engine refuses', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'not_allowed', message: 'No puedes darle tareas a Desarrollo.' }), { status: 403 }));
    await expect(createPlanTask(engine, 'o', { title: 'X' })).rejects.toMatchObject({ code: 'not_allowed' });
  });
});
