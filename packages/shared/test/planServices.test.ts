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

/** A client whose tables answer these rows, a page at a time, and that records what it was asked. */
function client(tables: Record<string, unknown[]>) {
  const asked: Array<{ table: string; org: unknown; range: [number, number] }> = [];
  /** The organisation each unpaged read filtered by. */
  const askedUnpaged: Array<{ table: string; org: unknown }> = [];
  const c = {
    from(table: string) {
      const q = {
        org: undefined as unknown,
        select: () => q,
        eq: (_col: string, v: unknown) => ((q.org = v), q),
        order: () => q,
        returns: async () => {
          askedUnpaged.push({ table, org: q.org });
          return { data: tables[table] ?? [], error: null };
        },
        range: (from: number, to: number) => {
          asked.push({ table, org: q.org, range: [from, to] });
          const rows = (tables[table] ?? []).slice(from, to + 1);
          return { returns: async () => ({ data: rows, error: null }) };
        },
      };
      return q;
    },
  };
  return { c: c as unknown as SupabaseClient, asked, askedUnpaged };
}

describe('listPlan', () => {
  it('reads both tables of the organisation into the app’s words', async () => {
    const { c, asked, askedUnpaged } = client({ plan_milestones: [MILESTONE], plan_tasks: [TASK, { ...TASK, record_id: 'ficha', owner_kind: 'person', owner_name: 'Beto', agent_id: null, person_id: 'u-2', origin: null }] });
    const plan = await listPlan(c, 'org-1');
    expect(asked.every((a) => a.org === 'org-1')).toBe(true);
    // The engine reads with the service role: only this filter keeps another organisation’s `shown` out.
    expect(askedUnpaged).toEqual([{ table: 'plan_sources', org: 'org-1' }]);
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

  it('leaves out the mirrored tasks of a source nobody shows, and of an idea or a retired plan until done', async () => {
    const { c } = client({
      plan_milestones: [],
      plan_sources: [
        { repo: 'o/shown', shown: true },
        { repo: 'o/hidden', shown: false },
      ],
      plan_tasks: [
        TASK,
        mirrored('ready', 'o/shown', 'ready', 'todo'),
        mirrored('ongoing', 'o/shown', 'ongoing'),
        mirrored('idea', 'o/shown', 'ideas', 'todo'),
        mirrored('retired', 'o/shown', 'retirado'),
        mirrored('retired-done', 'o/shown', 'retirado', 'done'),
        mirrored('hidden', 'o/hidden', 'ongoing'),
        mirrored('hidden-done', 'o/hidden', 'ongoing', 'done'),
        mirrored('no-source', 'o/unknown', 'ongoing'),
      ],
    });
    const plan = await listPlan(c, 'org-1');
    expect(plan.tasks.map((t) => t.id)).toEqual(['build', 'ready', 'ongoing', 'retired-done']);
    expect(plan.tasks[1]!.source).toEqual({ repo: 'o/shown', plan: 'ready', stage: 'ready' });
  });

  it('leaves out a mirrored task in a stage this build doesn’t know', async () => {
    const { c } = client({ plan_milestones: [], plan_sources: [{ repo: 'o/shown', shown: true }], plan_tasks: [mirrored('x', 'o/shown', 'aparcado', 'done')] });
    expect((await listPlan(c, 'org-1')).tasks).toEqual([]);
  });

  it('fails when the sources can’t be read, rather than showing the plan without them', async () => {
    const { c } = client({ plan_milestones: [], plan_tasks: [TASK] });
    const from = c.from.bind(c);
    const broken = { from: (table: string) => (table === 'plan_sources' ? { select: () => ({ eq: () => ({ returns: async () => ({ data: null, error: new Error('no plan_sources') }) }) }) } : from(table)) };
    await expect(listPlan(broken as unknown as SupabaseClient, 'org-1')).rejects.toThrow('no plan_sources');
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
