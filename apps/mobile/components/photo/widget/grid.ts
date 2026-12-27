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

/** The list with the item at `from` moved to `to`. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item!);
  return out;
}

/** A row further is further than a column: a hole at the end of the last row is the end of the list, not the row above. */
const ROW_WEIGHT = 1.5;

/**
 * Where a carried widget would land, its middle at `at`: of the places it could take, each with the others making
 * room, the nearest. Only among its own (pinned or not), as the pinned ones always come first.
 */
export function landing(widgets: Array<{ size: WidgetSize; pinned: boolean }>, from: number, at: { x: number; y: number }, layout: { width: number; cols: number; gap: number }): number {
  let best = from;
  let least = Number.POSITIVE_INFINITY;
  for (let to = 0; to < widgets.length; to++) {
    if (widgets[to]!.pinned !== widgets[from]!.pinned) continue;
    const { cells } = packWidgets(moved(widgets, from, to).map((w) => w.size), layout.cols);
    const r = cellRect(cells[to]!, layout.width, layout.cols, layout.gap);
    const far = Math.hypot(r.left + r.width / 2 - at.x, (r.top + r.height / 2 - at.y) * ROW_WEIGHT);
    // The same place from two positions: the one nearer to where it was.
    const same = Math.abs(far - least) < 0.5;
    if (same ? Math.abs(to - from) < Math.abs(best - from) : far < least) {
      best = to;
      least = far;
    }
  }
  return best;
}

/** How near the page's edge a finger makes it move, and how fast at most, in points a second. */
const EDGE = 72;
const EDGE_SPEED = 700;

/** How fast the page moves under a finger at `y`, up (negative) or down, in points a second. */
export function edgeSpeed(y: number, view: { top: number; bottom: number }): number {
  const into = y < view.top + EDGE ? y - (view.top + EDGE) : Math.max(0, y - (view.bottom - EDGE));
  return Math.max(-1, Math.min(1, into / EDGE)) * EDGE_SPEED;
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
