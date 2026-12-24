// test/planFixtures.ts
//
// Test-only: a milestone and a task of the plan with every field, for the Plan tab's tests.

import type { PlanMilestone, PlanTask } from '@ghostaff/shared';

export const milestone = (id: string, over: Partial<PlanMilestone> = {}): PlanMilestone => ({
  id,
  title: id,
  month: '2026-12',
  due: null,
  explanation: null,
  closed: false,
  note: null,
  proposal: false,
  proposedBy: null,
  doubt: null,
  origin: null,
  updatedAt: '2026-12-18T10:00:00Z',
  ...over,
});

export const task = (id: string, over: Partial<PlanTask> = {}): PlanTask => ({
  id,
  title: id,
  state: 'todo',
  owner: null,
  milestone: null,
  due: null,
  notes: null,
  created: '2026-12-10',
  done: null,
  agentToldAt: null,
  source: null,
  phase: null,
  proposal: false,
  proposedBy: null,
  doubt: null,
  origin: null,
  updatedAt: '2026-12-18T10:00:00Z',
  ...over,
});
