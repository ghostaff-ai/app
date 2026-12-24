// The plan's two tables in memory, kept as the record store's applyPlan writes them (plan.db.test.ts holds the real
// one to the same), and read back as the app's listPlan reads them: for plan.test.ts, planTools.test.ts and
// generalPlan.test.ts.

import type { Plan } from '@ghostaff/shared';
import type { SyncAgent } from '@ghostaff/shared/record';
import type { PlanMember, PlanMilestoneRow, PlanProjection, PlanTaskRow } from '../../src/plan';

export function fakePlanStore(agents: SyncAgent[], members: PlanMember[]) {
  const milestones = new Map<string, PlanMilestoneRow>();
  const tasks = new Map<string, PlanTaskRow>();
  const applied: PlanProjection[] = [];
  const store = {
    agents: async () => agents,
    planMembers: async () => members,
    planFiles: async () => ({
      milestones: [...milestones.values()].map((m) => ({ recordId: m.recordId, sha: m.sha })),
      tasks: [...tasks.values()].map((t) => ({ recordId: t.recordId, sha: t.sha, owner: t.owner, agentId: t.agentId, personId: t.personId, milestone: t.milestone, card: t.origin?.card ?? null, source: t.source })),
    }),
    applyPlan: async (_org: string, p: PlanProjection) => {
      applied.push(p);
      for (const id of p.goneMilestones) milestones.delete(id);
      for (const id of p.goneTasks) tasks.delete(id);
      for (const m of p.milestones) milestones.set(m.recordId, m);
      for (const t of p.tasks) {
        // `plan_tasks_source_plan_once`, checked row by row as Postgres checks a constraint that isn't deferrable.
        const twin = t.source && [...tasks.values()].find((o) => o.recordId !== t.recordId && o.source?.repo === t.source!.repo && o.source.plan === t.source!.plan);
        if (twin) throw Object.assign(new Error(`duplicate key value violates unique constraint "plan_tasks_source_plan_once" (${twin.recordId})`), { code: '23505' });
        tasks.set(t.recordId, t);
      }
      for (const o of p.owners) Object.assign(tasks.get(o.recordId)!, { agentId: o.agentId, personId: o.personId });
    },
  };
  /** The rows as the app reads them (listPlan). */
  const read = async (): Promise<Plan> => ({
    milestones: [...milestones.values()].map(({ recordId, sha: _sha, ...m }) => ({ ...m, id: recordId, updatedAt: '2026-12-18T10:00:00Z' })),
    tasks: [...tasks.values()].map(({ recordId, sha: _sha, agentId, personId, owner, ...t }) => ({
      ...t,
      id: recordId,
      owner: owner?.kind === 'agent' ? { kind: 'agent', agentId, slug: owner.slug } : owner ? { kind: 'person', userId: personId, name: owner.name } : null,
      agentToldAt: null,
      // No code evidence here: the database computes it (code_phase).
      phase: null,
      updatedAt: '2026-12-18T10:00:00Z',
    })),
  });
  return { store, milestones, tasks, applied, read };
}
