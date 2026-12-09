import type { AgentPhoto, FigureBlock, GoalBlock } from '@ghostaff/shared';
import { agoLabel, cardHeadline, goalProgress } from '@/lib/team/card';

const figure = (title: string): FigureBlock => ({ kind: 'figure', title, value: 1, unit: null, change: null, period: null });
const goal: GoalBlock = { kind: 'goal', title: 'Ventas', unit: '€', base: 0, from: '2026-12-01', target: 100, by: '2026-12-11', points: [['2026-12-06', 60]] };
const photo = (blocks: AgentPhoto['blocks']): AgentPhoto => ({ agentId: 'a', blocks, proposal: null, skipped: [], updatedAt: '2026-12-09T00:00:00Z', error: null }) as AgentPhoto;

describe('cardHeadline', () => {
  it('takes the photo’s first goal, wherever it is', () => {
    expect(cardHeadline(photo([figure('Caja'), goal]))).toEqual({ kind: 'goal', goal });
  });

  it('else its first three figures', () => {
    const h = cardHeadline(photo([figure('A'), { kind: 'headlines', did: 'x', found: null, changes: null }, figure('B'), figure('C'), figure('D')]));
    expect(h).toEqual({ kind: 'figures', figures: [figure('A'), figure('B'), figure('C')] });
  });

  it('shows nothing for an agent without a photo, or with nothing to headline', () => {
    expect(cardHeadline(undefined)).toBeNull();
    expect(cardHeadline(photo([{ kind: 'headlines', did: 'x', found: null, changes: null }]))).toBeNull();
  });
});

describe('goalProgress', () => {
  it('says how far the goal got and where its path is today', () => {
    expect(goalProgress(goal, new Date('2026-12-06T12:00:00'))).toEqual({ done: 0.6, due: 0.5 });
  });

  it('works for a goal that goes down, and keeps both inside the bar', () => {
    const down: GoalBlock = { ...goal, base: 100, target: 0, points: [['2026-12-06', 120]] };
    expect(goalProgress(down, new Date('2026-12-20T12:00:00'))).toEqual({ done: 0, due: 1 });
  });
});

describe('agoLabel', () => {
  const now = new Date('2026-12-09T15:00:00');
  it('says how long ago, short', () => {
    expect(agoLabel(new Date('2026-12-09T14:59:40').toISOString(), now)).toBe('ahora');
    expect(agoLabel(new Date('2026-12-09T14:55:00').toISOString(), now)).toBe('hace 5 min');
    expect(agoLabel(new Date('2026-12-09T12:30:00').toISOString(), now)).toBe('hace 2 h');
    expect(agoLabel(new Date('2026-12-08T23:00:00').toISOString(), now)).toBe('ayer');
    expect(agoLabel(new Date('2026-12-06T10:00:00').toISOString(), now)).toBe('hace 3 días');
    expect(agoLabel(new Date('2026-11-20T10:00:00').toISOString(), now)).toBe('20 nov');
  });
});
