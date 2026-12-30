import { describe, expect, it } from 'vitest';
import { growthBar, type GrowthCounts, growthGains, growthOf, growthParts } from '../src';

const none: GrowthCounts = { notes: 0, accounts: 0, ways: 0, agents: 0, routines: 0, rules: 0 };

describe('how Dirección grows', () => {
  it('starts at level 1 with both bars empty', () => {
    expect(growthOf(none)).toEqual({ level: 1, knows: { count: 0, step: 0, share: 0, left: 1 }, does: { count: 0, step: 0, share: 0, left: 1 } });
  });

  it('takes one more thing for each step than for the last', () => {
    expect([0, 1, 2, 3, 5, 6, 10].map((n) => growthBar(n).step)).toEqual([0, 1, 1, 2, 2, 3, 4]);
    expect(growthBar(4)).toEqual({ count: 4, step: 2, share: 1 / 3, left: 2 });
  });

  it('raises the one level from either bar, each thing counting the same', () => {
    expect(growthOf({ ...none, notes: 1 }).level).toBe(2);
    expect(growthOf({ ...none, rules: 1 }).level).toBe(2);
    expect(growthOf({ ...none, notes: 1, accounts: 1, ways: 1, agents: 1 }).level).toBe(4);
  });

  it('tells which bar grew and by how much, never one that shrank', () => {
    const before = growthOf({ ...none, notes: 2, agents: 2 });
    expect(growthGains(before, growthOf({ ...none, notes: 3, agents: 1 }))).toEqual([{ measure: 'knows', by: 1 }]);
    expect(growthGains(before, growthOf({ ...none, notes: 3, agents: 4 }))).toEqual([{ measure: 'does', by: 2 }, { measure: 'knows', by: 1 }]);
    expect(growthGains(before, before)).toEqual([]);
  });

  it('says what a bar is made of', () => {
    expect(growthParts({ ...none, notes: 12, accounts: 1, ways: 2 }, 'knows')).toBe('12 notas, 1 cuenta conectada y 2 formas de contarle cosas');
    expect(growthParts({ ...none, routines: 1 }, 'does')).toBe('1 tarea programada');
    expect(growthParts(none, 'does')).toBeNull();
  });
});
