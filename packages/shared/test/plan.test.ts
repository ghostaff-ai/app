import { describe, expect, it } from 'vitest';
import {
  isPlanDay,
  isMirrorShown,
  isPlanMonth,
  milestoneProgress,
  type PlanMilestone,
  planColumns,
  planCounts,
  planMonths,
  planProposals,
  type PlanTask,
  stripMilestones,
  tasksOfMilestone,
} from '../src/plan';

// The board's pure helpers (docs/decisions/roadmap.md, PR 1), shared by the app and the engine.

const task = (id: string, more: Partial<PlanTask> = {}): PlanTask => ({
  id,
  title: id,
  state: 'todo',
  owner: null,
  milestone: null,
  due: null,
  notes: null,
  created: '2026-12-01',
  done: null,
  agentToldAt: null,
  source: null,
  proposal: false,
  proposedBy: null,
  doubt: null,
  origin: null,
  updatedAt: '2026-12-18T10:00:00Z',
  ...more,
});

const milestone = (id: string, month: string, more: Partial<PlanMilestone> = {}): PlanMilestone => ({
  id,
  title: id,
  month,
  due: null,
  explanation: null,
  closed: false,
  note: null,
  proposal: false,
  proposedBy: null,
  doubt: null,
  origin: null,
  updatedAt: '2026-12-18T10:00:00Z',
  ...more,
});

const TASKS = [
  task('ficha', { milestone: 'android', state: 'doing', due: '2026-12-20' }),
  task('build', { milestone: 'android', state: 'done', done: '2026-12-15' }),
  task('capturas', { milestone: 'android', due: '2026-12-22' }),
  task('icono', { milestone: 'android', state: 'done', done: '2026-12-17' }),
  task('propuesta', { milestone: 'android', proposal: true, state: 'done' }),
  task('gestoria', { due: '2026-12-19' }),
  task('web'),
];

describe('the board', () => {
  it('counts a milestone’s progress over its accepted tasks only', () => {
    expect(milestoneProgress(TASKS, 'android')).toEqual({ done: 2, total: 4 });
    expect(milestoneProgress(TASKS, 'nada')).toEqual({ done: 0, total: 0 });
  });

  it('filters by milestone, or shows every accepted task under «Todo»', () => {
    expect(tasksOfMilestone(TASKS, 'android').map((t) => t.id)).toEqual(['ficha', 'build', 'capturas', 'icono']);
    expect(tasksOfMilestone(TASKS, null)).toHaveLength(6);
  });

  it('puts each task in its state’s column: by due date (none last), the done ones latest first', () => {
    const cols = planColumns(TASKS, null);
    expect(cols.todo.map((t) => t.id)).toEqual(['gestoria', 'capturas', 'web']);
    expect(cols.doing.map((t) => t.id)).toEqual(['ficha']);
    expect(cols.done.map((t) => t.id)).toEqual(['icono', 'build']);
  });

  it('counts each state under the filter', () => {
    expect(planCounts(TASKS, null)).toEqual({ todo: 3, doing: 1, done: 2 });
    expect(planCounts(TASKS, 'android')).toEqual({ todo: 1, doing: 1, done: 2 });
  });

  it('keeps the proposals apart, tasks and milestones', () => {
    const plan = { tasks: TASKS, milestones: [milestone('android', '2026-12'), milestone('clientes', '2027-02', { proposal: true })] };
    expect(planProposals(plan)).toEqual({ tasks: [TASKS[4]], milestones: [plan.milestones[1]] });
  });
});

describe('the strip', () => {
  it('shows the open, accepted milestones by month, a past one still open first', () => {
    const ms = [
      milestone('clientes', '2027-02'),
      milestone('android', '2026-12', { due: '2026-12-24' }),
      milestone('web', '2026-12', { due: '2026-12-10' }),
      milestone('viejo', '2026-10'),
      milestone('cerrado', '2026-12', { closed: true }),
      milestone('propuesto', '2026-12', { proposal: true }),
    ];
    expect(stripMilestones(ms).map((m) => m.id)).toEqual(['viejo', 'web', 'android', 'clientes']);
  });

  it('names this month and the next five, across a year', () => {
    expect(planMonths('2026-11-30')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04']);
    expect(planMonths('2026-12-18', 2)).toEqual(['2026-12', '2027-01']);
    expect(() => planMonths('2026-12')).toThrow(/not a day/);
  });
});

describe('days and months', () => {
  it('takes only days and months that exist', () => {
    expect(['2026-12-20', '2028-02-29'].every(isPlanDay)).toBe(true);
    expect(['2026-02-30', '2027-02-29', '2026-12-2', '20261220', null, 20].some(isPlanDay)).toBe(false);
    expect(isPlanMonth('2026-12')).toBe(true);
    expect(['2026-00', '2026-13', '2026-1', '2026-12-01'].some(isPlanMonth)).toBe(false);
  });
});

describe('isMirrorShown', () => {
  const from = (stage: 'ideas' | 'ready' | 'ongoing' | 'retirado', more: Partial<PlanTask> = {}) => task('t', { source: { repo: 'o/app', plan: 't', stage }, ...more });
  const shown = new Set(['o/app']);

  it('shows a task without a source, whatever is shown', () => {
    expect(isMirrorShown(task('t'), new Set())).toBe(true);
  });

  it('shows a ready or ongoing plan of a shown source, and any other stage only once done', () => {
    expect((['ideas', 'ready', 'ongoing', 'retirado'] as const).map((s) => isMirrorShown(from(s), shown))).toEqual([false, true, true, false]);
    expect((['ideas', 'retirado'] as const).map((s) => isMirrorShown(from(s, { state: 'done' }), shown))).toEqual([true, true]);
  });

  it('shows nothing of a source not shown, done or not', () => {
    expect(isMirrorShown(from('ongoing', { state: 'done' }), new Set(['o/other']))).toBe(false);
  });
});
