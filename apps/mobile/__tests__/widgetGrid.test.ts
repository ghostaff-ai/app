import { cellRect, columnsFor, moved, packWidgets, rectAt, withChange } from '@/components/photo/widget/grid';

describe('the widgets’ grid', () => {
  it('puts each where it first fits, so a small one fills the hole a large one leaves', () => {
    expect(packWidgets(['large', 'small', 'small'], 2)).toEqual({
      cells: [
        { x: 0, y: 0, w: 2, h: 2 },
        { x: 0, y: 2, w: 1, h: 1 },
        { x: 1, y: 2, w: 1, h: 1 },
      ],
      rows: 3,
    });
    // The medium one doesn't fit beside the first small one: the second small one does.
    expect(packWidgets(['small', 'medium', 'small'], 2).cells).toEqual([
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 0, y: 1, w: 2, h: 1 },
      { x: 1, y: 0, w: 1, h: 1 },
    ]);
    expect(packWidgets([], 2)).toEqual({ cells: [], rows: 0 });
  });

  it('has two columns on a phone and four where there is room', () => {
    expect(columnsFor(390)).toBe(2);
    expect(columnsFor(720)).toBe(4);
    expect(packWidgets(['medium', 'medium'], 4)).toEqual({
      cells: [
        { x: 0, y: 0, w: 2, h: 1 },
        { x: 2, y: 0, w: 2, h: 1 },
      ],
      rows: 1,
    });
  });

  it('turns a cell into points, gaps included, and finds which one a finger is on', () => {
    const rects = [cellRect({ x: 0, y: 0, w: 2, h: 2 }, 212, 2, 12), cellRect({ x: 1, y: 2, w: 1, h: 1 }, 212, 2, 12)];
    expect(rects).toEqual([
      { left: 0, top: 0, width: 212, height: 212 },
      { left: 112, top: 224, width: 100, height: 100 },
    ]);
    expect(rectAt(rects, 50, 50)).toBe(0);
    expect(rectAt(rects, 150, 300)).toBe(1);
    expect(rectAt(rects, 50, 300)).toBeNull();
  });

  it('moves one to where it is dropped', () => {
    expect(moved(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moved(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

describe('a change by hand, shown before it is written', () => {
  const ventas = { title: 'Ventas', kind: 'series' as const };
  const caja = { title: 'Caja', kind: 'figure' as const };

  it('keeps the new order', () => {
    expect(withChange({ order: [], widgets: [] }, { op: 'order', order: [caja, ventas] })).toEqual({ order: [caja, ventas], widgets: [] });
  });

  it('adds a look on top of what the widget had, and a reset takes it all away', () => {
    const s = { order: [], widgets: [{ ...ventas, color: 'pink' as const }, { ...caja, pinned: true }] };
    const after = withChange(s, { op: 'look', ref: { title: 'ventas', kind: 'series' }, patch: { chart: 'area', name: 'Lo vendido' } });
    expect(after.widgets).toEqual([{ ...caja, pinned: true }, { title: 'ventas', kind: 'series', color: 'pink', chart: 'area', name: 'Lo vendido' }]);
    expect(withChange(after, { op: 'reset', ref: ventas }).widgets).toEqual([{ ...caja, pinned: true }]);
  });

  it('a blank title gives the agent’s back', () => {
    const s = { order: [], widgets: [{ ...ventas, name: 'Lo vendido' }] };
    expect(withChange(s, { op: 'look', ref: ventas, patch: { name: '  ' } }).widgets).toEqual([ventas]);
  });
});
