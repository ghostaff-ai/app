// The catalogue of blocks an agent draws and the app draws for it (docs/plans/ongoing/agent-photo.md,
// decision 1; sede-and-trays.md, decision 7): the same pieces on an agent's photo, on a decision and in
// a chat message. The agent chooses which and gives the data, in Spanish (record/blocks.ts reads it);
// the app draws each with its own components, never free HTML. Pure, no I/O.

import type { BlockLook, WidgetColor } from './widgets';

/** How the agent wants a block drawn among its widgets (widget-look.md); a person's changes go on top (WidgetSettings). Decisions and messages ignore it. */
interface WithLook {
  look?: BlockLook;
}

/** A point of a series: its day (`YYYY-MM-DD`) or a label, and its value. */
export type PhotoPoint = [string, number];

/** A goal: where it started, where it is, where it has to get and by when. Its verdict is ours (goalVerdict). */
export interface GoalBlock extends WithLook {
  kind: 'goal';
  title: string;
  unit: string | null;
  /** Where it started, on `from`. */
  base: number;
  from: string;
  target: number;
  /** The day it has to be reached. */
  by: string;
  /** What happened, oldest first; the last point is where it is now. */
  points: PhotoPoint[];
}

/** A number with how it moved against its last period. */
export interface FigureBlock extends WithLook {
  kind: 'figure';
  title: string;
  value: number;
  unit: string | null;
  /** The change against the last period, as a fraction: 0.06 is +6 %. */
  change: number | null;
  period: string | null;
  /** How it got here, oldest first: drawn small under the number. Absent when the agent keeps no history. */
  points?: PhotoPoint[];
}

export interface SeriesBlock extends WithLook {
  kind: 'series';
  title: string;
  unit: string | null;
  shape: 'lines' | 'bars';
  points: PhotoPoint[];
  /** The period before, one value per point: drawn faint behind, and what the last one is compared with. */
  previous?: number[];
  /** What is usual for this measure, low to high: drawn as a band behind it. Absent when not said. */
  normal?: [number, number];
  /** What to say large instead of the last value, and under it instead of the last change: a whole day's pulse is its range. */
  said?: string;
  note?: string;
}

/** One number of what a run did («12», «vídeos revisados»). `tone` says whether it is good news or worth a look. */
export interface HeadlineStat {
  value: string;
  label: string;
  tone: Tone | null;
}

/** What the agent did last: the one thing to know, a few numbers of it, and three lines (did, found, changes). */
export interface HeadlinesBlock extends WithLook {
  kind: 'headlines';
  /** The one sentence to read if nothing else is. Absent on photos written before it existed. */
  headline?: string | null;
  stats?: HeadlineStat[];
  did: string | null;
  found: string | null;
  changes: string | null;
}

export type ListItemState = 'waiting' | 'done' | 'planned' | 'failed';

export interface ListBlock extends WithLook {
  kind: 'list';
  title: string;
  items: ListItem[];
}

export interface ListItem {
  title: string;
  detail: string | null;
  state: ListItemState | null;
  /** The day it is due (`YYYY-MM-DD`). */
  due?: string | null;
  /** Who asks for it or waits for it: a person or an agent, by name. */
  by?: string | null;
  /** How far along it is: done and total («3 de 5 clips»). */
  progress?: [number, number] | null;
}

/** A few values side by side, one of them marked (the one the agent proposes, or yours). */
export interface BarsBlock extends WithLook {
  kind: 'bars';
  title: string;
  unit: string | null;
  bars: { label: string; value: number; marked: boolean }[];
}

/** A comparison: a header and rows of cells, each row as long as the header. */
export interface TableBlock extends WithLook {
  kind: 'table';
  title: string;
  header: string[];
  rows: string[][];
  /** The column that is each row's figure, with its values: drawn as a bar beside it. */
  measure?: TableColumn;
  /** The column that says how each row moved, as fractions (0.08 is +8 %): drawn as ▲ or ▼. */
  delta?: TableColumn;
}

/** A column of a table read as numbers, one per row. */
export interface TableColumn {
  column: number;
  values: number[];
}

/**
 * Cohorts: for each group that started together («oct 2026»), its value at each period since it
 * started (month 0, 1, 2…), oldest cohort first. Drawn as one line per cohort, `highlight` in the
 * accent (the newest when none is named) and the rest muted.
 */
export interface CohortsBlock extends WithLook {
  kind: 'cohorts';
  title: string;
  unit: string | null;
  /** What one step is («mes», «semana»), for the axis; null when not said. */
  period: string | null;
  cohorts: { label: string; values: number[] }[];
  /** The label of the cohort to set apart, as written in `cohorts`. */
  highlight: string | null;
  /** What the table says, in a few words («dic aguanta mejor»). */
  note?: string | null;
}

/** What a value says, in the app's colours: good (green), nothing apart (the widget's colour) or worth a look (orange). */
export type Tone = 'good' | 'normal' | 'watch';

export interface Gauge {
  label: string;
  /** Null while there is no reading yet: an empty ring and a dash, never a 0. */
  value: number | null;
  max: number;
  /** What the ring says inside, when it isn't the number itself («7 h 20»). */
  text: string | null;
  unit: string | null;
  detail: string | null;
  tone: Tone | null;
  color: WidgetColor | null;
}

/** One to three measures of the same moment, each a ring filled up to its maximum. */
export interface GaugesBlock extends WithLook {
  kind: 'gauges';
  title: string;
  gauges: Gauge[];
}

export type ReadingMove = 'up' | 'down' | 'same';

export interface Reading {
  label: string;
  value: string;
  /** Where it falls among low, middle and good: three marks, one lit. */
  level: 1 | 2 | 3 | null;
  /** How it moved against what is usual. */
  move: ReadingMove | null;
  /** Whether that move is good: a resting pulse going down is. */
  tone: Tone | null;
}

/** What a figure is made of: a row per part, with its level or how it moved. */
export interface ReadingsBlock extends WithLook {
  kind: 'readings';
  title: string;
  readings: Reading[];
  /** What the moves are against («frente a tus 30 noches»). */
  against: string | null;
}

/** A stretch of time split among lanes, one after another: a night's stages, a day's shifts. */
export interface SpansBlock extends WithLook {
  kind: 'spans';
  title: string;
  /** Local time it starts, HH:MM. */
  start: string;
  lanes: { label: string; detail: string | null }[];
  /** In order, each from where the one before ended: its lane's place in `lanes`, and its minutes. */
  spans: { lane: number; minutes: number }[];
}

/** Every block the app draws. A kind an older app doesn't know is left out by drawableBlocks, never a crash. */
export type Block = GoalBlock | FigureBlock | SeriesBlock | HeadlinesBlock | ListBlock | BarsBlock | TableBlock | CohortsBlock | GaugesBlock | ReadingsBlock | SpansBlock;

export type BlockKind = Block['kind'];

/** What one block may hold. A block over them is skipped and named. */
export const BLOCK_LIMITS = { text: 200, points: 200, items: 20, bars: 12, columns: 5, rows: 12, cohorts: 12, periods: 24, stats: 3, gauges: 3, readings: 8, lanes: 5, spans: 200 } as const;

/** Which block a person touched: two may share a title (a figure and its series), not a title and a kind. */
export interface BlockRef {
  title: string;
  kind: BlockKind;
}

/** A block's ref, as archiving and a person's widget settings name it. */
export const blockRef = (b: Block): BlockRef => ({ title: blockTitle(b), kind: b.kind });

/** How a block is named: its title, or «Titulares», which has none. */
export const blockTitle = (b: Block): string => (b.kind === 'headlines' ? 'Titulares' : b.title);

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isList = (v: unknown, each: (x: unknown) => boolean) => Array.isArray(v) && v.every(each);
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Whether a stored block has the shape its view draws; a kind this app doesn't know is not. */
const SHAPES: Record<BlockKind, (b: Record<string, unknown>) => boolean> = {
  goal: (b) => typeof b.title === 'string' && isList(b.points, Array.isArray) && (b.points as unknown[]).length > 0,
  figure: (b) => typeof b.title === 'string' && isNumber(b.value),
  series: (b) => typeof b.title === 'string' && isList(b.points, Array.isArray) && (b.points as unknown[]).length > 0,
  headlines: () => true,
  list: (b) => typeof b.title === 'string' && isList(b.items, isMap),
  bars: (b) => typeof b.title === 'string' && isList(b.bars, (x) => isMap(x) && isNumber(x.value)),
  table: (b) => typeof b.title === 'string' && Array.isArray(b.header) && isList(b.rows, Array.isArray),
  cohorts: (b) =>
    typeof b.title === 'string' && isList(b.cohorts, (c) => isMap(c) && typeof c.label === 'string' && isList(c.values, isNumber) && (c.values as unknown[]).length > 0) &&
    (b.cohorts as unknown[]).length > 0,
  gauges: (b) => typeof b.title === 'string' && isList(b.gauges, (g) => isMap(g) && typeof g.label === 'string' && isNumber(g.max) && (g.value === null || isNumber(g.value))) && (b.gauges as unknown[]).length > 0,
  readings: (b) => typeof b.title === 'string' && isList(b.readings, (r) => isMap(r) && typeof r.label === 'string' && typeof r.value === 'string'),
  spans: (b) =>
    typeof b.title === 'string' && typeof b.start === 'string' && isList(b.lanes, isMap) &&
    isList(b.spans, (s) => isMap(s) && isNumber(s.minutes) && !!(b.lanes as unknown[])[s.lane as number]) && (b.spans as unknown[]).length > 0,
};

const isText = (v: unknown) => typeof v === 'string';
const isPoint = (p: unknown) => Array.isArray(p) && isText(p[0]) && isNumber(p[1]);
const isDay = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isColumn = (v: unknown, b: Record<string, unknown>) => isMap(v) && Number.isInteger(v.column) && isList(v.values, isNumber) && (v.values as unknown[]).length === (b.rows as unknown[]).length;
const isProgress = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n)) && v[1] >= 1 && v[0] >= 0 && v[0] <= v[1];

type Fits = (v: unknown, b: Record<string, unknown>) => boolean;

/** What each kind may carry beyond its first shape (widget-content.md), and the shape each must have to be drawn from. */
const EXTRAS: Partial<Record<BlockKind, Record<string, Fits>>> = {
  headlines: { headline: isText, stats: (v) => isList(v, (s) => isMap(s) && isText(s.value) && isText(s.label)) },
  figure: { points: (v) => isList(v, isPoint) && (v as unknown[]).length > 1 },
  series: { previous: (v, b) => isList(v, isNumber) && (v as unknown[]).length === (b.points as unknown[]).length },
  table: { measure: isColumn, delta: isColumn },
  cohorts: { note: isText },
};
const ITEM_EXTRAS: Record<string, Fits> = { due: isDay, by: isText, progress: isProgress };

/** `b` without those of `extras` it carries in a shape that can't be drawn from; itself when all fit. An absent or null one is left as it is. */
function without(b: Record<string, unknown>, extras: Record<string, Fits>): Record<string, unknown> {
  const off = Object.keys(extras).filter((k) => b[k] !== undefined && b[k] !== null && !extras[k]!(b[k], b));
  if (!off.length) return b;
  const kept = { ...b };
  for (const k of off) delete kept[k];
  return kept;
}

/** A stored block with only the extras this app can draw from: one it can't read is dropped, and the block draws as it did before it had it. */
function tidied(kind: BlockKind, b: Record<string, unknown>): Record<string, unknown> {
  const extras = EXTRAS[kind];
  const out = extras ? without(b, extras) : b;
  if (kind !== 'list') return out;
  const items = (out.items as Record<string, unknown>[]).map((it) => without(it, ITEM_EXTRAS));
  return items.some((it, i) => it !== (out.items as unknown[])[i]) ? { ...out, items } : out;
}

/** Whether a word names a block the app draws. */
export const isBlockKind = (v: unknown): v is BlockKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(SHAPES, v);

/** One stored block, if this app can draw it: what the database holds was written by an engine that may be newer. */
export function drawableBlock(v: unknown): Block | null {
  if (!isMap(v)) return null;
  const kind = String(v.kind);
  // Own keys only: a kind named like Object's own («constructor») is no kind.
  const fits = Object.prototype.hasOwnProperty.call(SHAPES, kind) ? SHAPES[kind as BlockKind] : undefined;
  return fits && fits(v) ? (tidied(kind as BlockKind, v) as unknown as Block) : null;
}

/** Stored blocks (a decision's, a photo's, a message's), only those this app can draw. Anything but a list is none. */
export function drawableBlocks(v: unknown): Block[] {
  if (!Array.isArray(v)) return [];
  return v.map(drawableBlock).filter((b): b is Block => b !== null);
}

/**
 * The kinds the first apps draw (before 2026-12-09). Those builds draw a photo's blocks unchecked and
 * crash on any other kind, so `agent_photos.blocks` and `.proposal` keep only these (photoForOlderApps).
 */
export const FIRST_KINDS: readonly BlockKind[] = ['goal', 'figure', 'series', 'headlines', 'list'];

/** A block as an app from before 2026-12-09 can draw it: itself, or a list that names it and asks to update. */
export function forOlderApps(b: Block): Block {
  if (FIRST_KINDS.includes(b.kind)) return b;
  return { kind: 'list', title: blockTitle(b), items: [{ title: 'Actualiza Ghostaff para ver este gráfico.', detail: null, state: null }] };
}
