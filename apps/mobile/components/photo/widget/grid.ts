import { sameRef, type WidgetSettings, type WidgetSize } from '@ghostaff/shared';
import type { WidgetChange } from '@ghostaff/shared/record';

// Where each widget sits on the grid, iOS's way (widget-look.md): small a square, medium a whole row of two, large two
// rows. Each one takes the first place it fits, so a small one fills the hole a large one leaves. Pure.

/** A widget's place, in grid units. */
export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

const UNITS: Record<WidgetSize, [number, number]> = { small: [1, 1], medium: [2, 1], large: [2, 2] };

/** Two columns on a phone; four where there is room for small ones side by side twice. */
export const columnsFor = (width: number) => (width >= 640 ? 4 : 2);

/** Each widget's cell, in order, and how many rows they take. */
export function packWidgets(sizes: WidgetSize[], cols: number): { cells: Cell[]; rows: number } {
  const taken: boolean[][] = [];
  const free = (x: number, y: number, w: number, h: number) => {
    for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) if (taken[r]?.[c]) return false;
    return true;
  };
  let rows = 0;
  const cells = sizes.map((size) => {
    const [w, h] = UNITS[size];
    for (let y = 0; ; y++) {
      for (let x = 0; x + w <= cols; x++) {
        if (!free(x, y, w, h)) continue;
        for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) (taken[r] ??= [])[c] = true;
        rows = Math.max(rows, y + h);
        return { x, y, w, h };
      }
    }
  });
  return { cells, rows };
}

/** A cell in points, for a grid `width` wide with `cols` columns and `gap` between them. */
export function cellRect(cell: Cell, width: number, cols: number, gap: number) {
  const unit = (width - gap * (cols - 1)) / cols;
  return { left: cell.x * (unit + gap), top: cell.y * (unit + gap), width: cell.w * unit + (cell.w - 1) * gap, height: cell.h * unit + (cell.h - 1) * gap };
}

/** Which rect a point falls in, or null. */
export function rectAt(rects: Array<{ left: number; top: number; width: number; height: number }>, x: number, y: number): number | null {
  const at = rects.findIndex((r) => x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height);
  return at < 0 ? null : at;
}

/** The list with the item at `from` moved to `to`. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item!);
  return out;
}

/** The settings as a change leaves them, shown before the engine has written it (it checks, and says why if not). */
export function withChange(s: WidgetSettings, change: WidgetChange): WidgetSettings {
  if (change.op === 'order') return { ...s, order: change.order };
  const rest = s.widgets.filter((e) => !sameRef(e, change.ref));
  if (change.op === 'reset') return { ...s, widgets: rest };
  const entry = { ...(s.widgets.find((e) => sameRef(e, change.ref)) ?? {}), ...change.patch, ...change.ref };
  if (entry.name !== undefined && !entry.name.trim()) delete entry.name;
  return { ...s, widgets: [...rest, entry] };
}
