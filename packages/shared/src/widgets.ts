// How an agent's widgets look and in what order (docs/plans/ongoing/widget-look.md): the agent gives each block
// a look by default (`aspecto` in its photo), people change it on top (`foto-ajustes.yaml`, WidgetSettings), and
// the app falls back on a default per kind. arrangeWidgets resolves the three into what is drawn. Pure, no I/O.

import { type Block, type BlockKind, type BlockRef, blockTitle, isBlockKind } from './blocks';

export const WIDGET_SIZES = ['small', 'medium', 'large'] as const;
/** Small is a square, half a row; medium a whole row; large a whole row twice as tall. */
export type WidgetSize = (typeof WIDGET_SIZES)[number];

export const WIDGET_STYLES = ['plain', 'tint', 'fill'] as const;
/** Claro (a white card, its colour as an accent), Tinte (a wash of its colour) or Color (filled with its gradient). */
export type WidgetStyle = (typeof WIDGET_STYLES)[number];

/** The widgets' own palette: none of the app's orange, green or red, which say «te espera», autonomy and errors. */
export const WIDGET_COLORS = ['violet', 'blue', 'teal', 'pink', 'sky', 'ink'] as const;
export type WidgetColor = (typeof WIDGET_COLORS)[number];

export const WIDGET_CHARTS = ['path', 'ring', 'progress', 'figure', 'lines', 'bars', 'area', 'horizontal', 'heatmap', 'table', 'list', 'headlines', 'rings', 'rows', 'stages'] as const;
export type WidgetChart = (typeof WIDGET_CHARTS)[number];

/** How a block is drawn among the widgets. Every key optional: what is missing comes from further down. */
export interface BlockLook {
  size?: WidgetSize;
  style?: WidgetStyle;
  color?: WidgetColor;
  chart?: WidgetChart;
  /** Shown first, among at most MAX_PINNED. */
  pinned?: boolean;
}

/** What people changed of one widget: which block, by the agent's title, and the keys they set. */
export interface WidgetEntry extends BlockRef, BlockLook {
  /** The title people gave it, drawn instead of the agent's. */
  name?: string;
}

/** People's changes to an agent's widgets, shared by the whole team: written only by Ghostaff. */
export interface WidgetSettings {
  /** The order people left them in; blocks not in it go after, in the agent's order. */
  order: BlockRef[];
  widgets: WidgetEntry[];
}

export const NO_WIDGET_SETTINGS: WidgetSettings = { order: [], widgets: [] };

/** How many widgets may be pinned: more and nothing stands out. */
export const MAX_PINNED = 3;

/** A widget as it is drawn: its block and every key of its look, resolved. */
export interface Widget {
  block: Block;
  ref: BlockRef;
  /** People's title, else the agent's. */
  name: string;
  size: WidgetSize;
  style: WidgetStyle;
  color: WidgetColor;
  chart: WidgetChart;
  pinned: boolean;
  /** People changed something of it, so «Restablecer» has something to undo. */
  changed: boolean;
}

const CHARTS: Record<BlockKind, readonly WidgetChart[]> = {
  goal: ['path', 'ring', 'progress', 'figure'],
  figure: ['figure'],
  series: ['lines', 'bars', 'area', 'figure'],
  headlines: ['headlines'],
  list: ['list'],
  bars: ['bars', 'horizontal'],
  table: ['table'],
  cohorts: ['lines', 'heatmap'],
  gauges: ['rings'],
  readings: ['rows'],
  spans: ['stages'],
};

/** The charts a kind's data can be drawn as, its usual one first. */
export const chartsFor = (kind: BlockKind): readonly WidgetChart[] => CHARTS[kind];

/** The sizes a kind drawn as `chart` fits in, smallest first. */
export function sizesFor(kind: BlockKind, chart: WidgetChart): readonly WidgetSize[] {
  if (kind === 'figure') return ['small', 'medium'];
  if (chart === 'ring' || chart === 'figure' || (kind === 'series' && chart === 'lines')) return WIDGET_SIZES;
  return ['medium', 'large'];
}

/** Whether people's ref and a block's name the same block: same kind, same title whatever its case. */
export const sameRef = (a: BlockRef, b: BlockRef) => a.kind === b.kind && a.title.trim().toLocaleLowerCase('es') === b.title.trim().toLocaleLowerCase('es');

const ROTATION: readonly WidgetColor[] = ['violet', 'blue', 'teal', 'pink', 'sky'];

/** The app's look for a block nobody gave one: designed to look good alone. `firstGoal` is its agent's first goal, pinned. */
export function defaultLook(block: Block, index: number, firstGoal: boolean): Required<BlockLook> {
  const color = ROTATION[index % ROTATION.length]!;
  switch (block.kind) {
    case 'goal':
      return firstGoal ? { size: 'large', style: 'fill', color, chart: 'path', pinned: true } : { size: 'medium', style: 'plain', color, chart: 'path', pinned: false };
    case 'figure':
      return { size: 'small', style: 'plain', color, chart: 'figure', pinned: false };
    case 'series':
      return { size: 'medium', style: 'plain', color, chart: block.shape === 'bars' ? 'bars' : 'lines', pinned: false };
    case 'headlines':
      return { size: 'medium', style: 'plain', color: 'ink', chart: 'headlines', pinned: false };
    default:
      return { size: 'medium', style: 'plain', color, chart: CHARTS[block.kind][0]!, pinned: false };
  }
}

const first = <T>(ok: (v: T) => boolean, ...vs: Array<T | undefined>): T | undefined => vs.find((v): v is T => v !== undefined && ok(v));

/** What a widget is called until people name it: its block's title, and «Última ejecución» for the headlines, which have none. */
export const widgetTitle = (block: Block): string => (block.kind === 'headlines' ? 'Última ejecución' : blockTitle(block));

/** One block's widget: people's look, then the agent's, then the default; a size its chart can't take moves to the nearest it can. */
function resolve(block: Block, index: number, firstGoal: boolean, entry: WidgetEntry | undefined): Widget {
  const def = defaultLook(block, index, firstGoal);
  const agent = block.look ?? {};
  const charts = CHARTS[block.kind];
  const chart = first((c) => charts.includes(c), entry?.chart, agent.chart, def.chart) ?? charts[0]!;
  const sizes = sizesFor(block.kind, chart);
  const size = first((s) => sizes.includes(s), entry?.size, agent.size, def.size) ?? sizes[0]!;
  const any = () => true;
  const name = entry?.name?.trim();
  return {
    block,
    ref: { title: blockTitle(block), kind: block.kind },
    name: name || widgetTitle(block),
    size,
    chart,
    style: first(any, entry?.style, agent.style) ?? def.style,
    color: first(any, entry?.color, agent.color) ?? def.color,
    pinned: first(any, entry?.pinned, agent.pinned) ?? def.pinned,
    changed: entry !== undefined && Object.keys(entry).some((k) => k !== 'title' && k !== 'kind'),
  };
}

/**
 * The widgets as they are drawn: pinned first (the first MAX_PINNED of them), then in people's order, then
 * those it doesn't name in the agent's order.
 */
export function arrangeWidgets(blocks: Block[], settings: WidgetSettings = NO_WIDGET_SETTINGS): Widget[] {
  const firstGoal = blocks.findIndex((b) => b.kind === 'goal');
  let pinned = 0;
  const widgets = blocks.map((b, i) => {
    const ref = { title: blockTitle(b), kind: b.kind };
    const w = resolve(b, i, i === firstGoal, settings.widgets.find((e) => sameRef(e, ref)));
    if (w.pinned && ++pinned > MAX_PINNED) w.pinned = false;
    return w;
  });
  const rank = (w: Widget) => {
    const at = settings.order.findIndex((r) => sameRef(r, w.ref));
    return at < 0 ? Number.POSITIVE_INFINITY : at;
  };
  return widgets
    .map((w, i) => ({ w, i, rank: rank(w) }))
    .sort((a, b) => Number(b.w.pinned) - Number(a.w.pinned) || a.rank - b.rank || a.i - b.i)
    .map((x) => x.w);
}

const isRef = (v: unknown): v is BlockRef => !!v && typeof v === 'object' && typeof (v as BlockRef).title === 'string' && isBlockKind((v as BlockRef).kind);
const pickOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined);

/** Stored settings (`agent_photos.settings`), what this app can use of them: written by an engine that may be newer. */
export function drawableWidgetSettings(v: unknown): WidgetSettings {
  if (!v || typeof v !== 'object') return NO_WIDGET_SETTINGS;
  const s = v as { order?: unknown; widgets?: unknown };
  const order = Array.isArray(s.order) ? s.order.filter(isRef).map((r) => ({ title: r.title, kind: r.kind })) : [];
  const widgets = (Array.isArray(s.widgets) ? s.widgets.filter(isRef) : []).map((e) => {
    const x = e as WidgetEntry;
    const entry: WidgetEntry = { title: x.title, kind: x.kind };
    const size = pickOf(WIDGET_SIZES, x.size);
    const style = pickOf(WIDGET_STYLES, x.style);
    const color = pickOf(WIDGET_COLORS, x.color);
    const chart = pickOf(WIDGET_CHARTS, x.chart);
    if (size) entry.size = size;
    if (style) entry.style = style;
    if (color) entry.color = color;
    if (chart) entry.chart = chart;
    if (typeof x.pinned === 'boolean') entry.pinned = x.pinned;
    if (typeof x.name === 'string' && x.name.trim()) entry.name = x.name;
    return entry;
  });
  return { order, widgets };
}
