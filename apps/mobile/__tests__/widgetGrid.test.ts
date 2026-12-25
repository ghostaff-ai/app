import { cellRect, columnsFor, edgeSpeed, landing, moved, packWidgets, withChange } from '@/components/photo/widget/grid';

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

  it('turns a cell into points, gaps included', () => {
    expect(cellRect({ x: 0, y: 0, w: 2, h: 2 }, 212, 2, 12)).toEqual({ left: 0, top: 0, width: 212, height: 212 });
    expect(cellRect({ x: 1, y: 2, w: 1, h: 1 }, 212, 2, 12)).toEqual({ left: 112, top: 224, width: 100, height: 100 });
  });

  it('moves one to where it is dropped', () => {
    expect(moved(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moved(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

describe('where a carried widget would land', () => {
  // 212 wide, two columns: a small one is 100, and the next starts 112 further.
  const layout = { width: 212, cols: 2, gap: 12 };
  const w = (size: 'small' | 'medium' | 'large' = 'small', pinned = false) => ({ size, pinned });

  it('is the place nearest to its middle', () => {
    const four = [w(), w(), w(), w()];
    expect(landing(four, 0, { x: 50, y: 50 }, layout)).toBe(0);
    expect(landing(four, 0, { x: 150, y: 60 }, layout)).toBe(1);
    expect(landing(four, 0, { x: 160, y: 170 }, layout)).toBe(3);
    expect(landing(four, 3, { x: 40, y: 40 }, layout)).toBe(0);
  });

  it('takes an empty place, and one past the end', () => {
    // The third small one sits alone in its row: the hole beside it is the end of the list.
    expect(landing([w(), w(), w()], 0, { x: 162, y: 162 }, layout)).toBe(2);
    expect(landing([w(), w(), w()], 0, { x: 50, y: 900 }, layout)).toBe(2);
  });

  it('counts with the others making room, whatever their size', () => {
    const mixed = [w('large'), w(), w()];
    expect(landing(mixed, 1, { x: 50, y: 50 }, layout)).toBe(0);
    // After one small one or after both, it is drawn in the same place: the nearer to where it was.
    expect(landing(mixed, 0, { x: 106, y: 218 }, layout)).toBe(1);
  });

  it('never leaves its group: the pinned ones stay first', () => {
    const list = [w('small', true), w('small', true), w(), w()];
    expect(landing(list, 3, { x: 50, y: 50 }, layout)).toBe(2);
    expect(landing(list, 0, { x: 150, y: 162 }, layout)).toBe(1);
  });
});

describe('the page moving under a widget carried to its edge', () => {
  const view = { top: 100, bottom: 700 };

  it('is still away from the edges, and faster the nearer the finger', () => {
    expect(edgeSpeed(400, view)).toBe(0);
    expect(edgeSpeed(690, view)).toBeGreaterThan(edgeSpeed(650, view));
    expect(edgeSpeed(650, view)).toBeGreaterThan(0);
    expect(edgeSpeed(110, view)).toBe(-edgeSpeed(690, view));
  });

  it('has a top speed past the edge', () => {
    expect(edgeSpeed(5000, view)).toBe(edgeSpeed(700, view));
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
