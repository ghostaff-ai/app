import { describe, expect, it } from 'vitest';
import type { Block, FigureBlock, GoalBlock, SeriesBlock } from '../src/blocks';
import { arrangeWidgets, chartsFor, MAX_PINNED, sizesFor } from '../src/widgets';

// How the widgets are drawn (widget-look.md): people's look over the agent's over the kind's default.

const goal = (title: string, look?: GoalBlock['look']): GoalBlock => ({
  kind: 'goal',
  title,
  unit: null,
  base: 0,
  from: '2026-03-01',
  target: 3000,
  by: '2026-03-31',
  points: [['2026-03-10', 1000]],
  ...(look ? { look } : {}),
});
const figure = (title: string, look?: FigureBlock['look']): FigureBlock => ({ kind: 'figure', title, value: 12840, unit: null, change: 0.06, period: 'semana', ...(look ? { look } : {}) });
const series = (title: string, shape: SeriesBlock['shape'] = 'lines'): SeriesBlock => ({ kind: 'series', title, unit: null, shape, points: [['a', 1], ['b', 2]] });
const titles = (bs: Block[], s?: Parameters<typeof arrangeWidgets>[1]) => arrangeWidgets(bs, s).map((w) => w.name);

describe('charts and sizes', () => {
  it('offers only the charts a kind can draw, its usual one first', () => {
    expect(chartsFor('goal')).toEqual(['path', 'ring', 'progress', 'figure']);
    expect(chartsFor('series')).toEqual(['lines', 'bars', 'area', 'figure']);
    expect(chartsFor('table')).toEqual(['table']);
  });

  it('lets a small tile hold only what fits in one', () => {
    expect(sizesFor('goal', 'ring')).toContain('small');
    expect(sizesFor('goal', 'path')).toEqual(['medium', 'large']);
    expect(sizesFor('series', 'lines')).toContain('small');
    expect(sizesFor('series', 'area')).toEqual(['medium', 'large']);
    expect(sizesFor('figure', 'figure')).toEqual(['small', 'medium']);
    expect(sizesFor('table', 'table')).toEqual(['medium', 'large']);
  });
});

describe('arrangeWidgets', () => {
  it('gives a block nobody styled the default of its kind, the first goal large, filled and pinned', () => {
    const [g, f, s] = arrangeWidgets([goal('Descargas'), figure('TikTok'), series('Visitas', 'bars')]);
    expect(g).toMatchObject({ size: 'large', style: 'fill', chart: 'path', pinned: true, changed: false });
    expect(f).toMatchObject({ size: 'small', style: 'plain', chart: 'figure', pinned: false });
    expect(s).toMatchObject({ size: 'medium', chart: 'bars' });
  });

  it("takes the agent's look over the default, and people's over the agent's", () => {
    const blocks = [figure('TikTok', { style: 'tint', color: 'pink', size: 'medium' })];
    expect(arrangeWidgets(blocks)[0]).toMatchObject({ style: 'tint', color: 'pink', size: 'medium' });
    const w = arrangeWidgets(blocks, { order: [], widgets: [{ kind: 'figure', title: 'tiktok', style: 'fill', name: 'Seguidores' }] })[0]!;
    expect(w).toMatchObject({ style: 'fill', color: 'pink', size: 'medium', name: 'Seguidores', changed: true });
    expect(w.ref).toEqual({ kind: 'figure', title: 'TikTok' });
  });

  it("applies people's change to the block of that kind only, when a figure and a series share a title", () => {
    const [f, s] = arrangeWidgets([figure('Visitas'), series('Visitas')], { order: [], widgets: [{ kind: 'series', title: 'Visitas', chart: 'area' }] });
    expect(f!.chart).toBe('figure');
    expect(s!.chart).toBe('area');
  });

  it('moves a size the chart cannot take to the smallest it can, and ignores a chart the kind cannot draw', () => {
    const w = arrangeWidgets([series('Visitas')], { order: [], widgets: [{ kind: 'series', title: 'Visitas', chart: 'area', size: 'small' }] })[0]!;
    expect(w).toMatchObject({ chart: 'area', size: 'medium' });
    expect(arrangeWidgets([figure('TikTok', { chart: 'ring' })])[0]!.chart).toBe('figure');
  });

  it("puts the pinned first, then people's order, then the rest in the agent's order", () => {
    const blocks = [figure('A'), figure('B'), figure('C'), figure('D', { pinned: true })];
    expect(titles(blocks, { order: [{ kind: 'figure', title: 'C' }, { kind: 'figure', title: 'A' }], widgets: [] })).toEqual(['D', 'C', 'A', 'B']);
  });

  it(`pins ${MAX_PINNED} at most, the first ones`, () => {
    const blocks = ['A', 'B', 'C', 'D'].map((t) => figure(t, { pinned: true }));
    expect(arrangeWidgets(blocks).filter((w) => w.pinned).map((w) => w.name)).toEqual(['A', 'B', 'C']);
  });

  it("forgets people's entries for blocks that are gone, and a blank name", () => {
    const [w] = arrangeWidgets([figure('TikTok')], { order: [{ kind: 'goal', title: 'Gone' }], widgets: [{ kind: 'figure', title: 'TikTok', name: '  ' }] });
    expect(w!.name).toBe('TikTok');
  });
});
