import {
  type BarsBlock,
  type CohortsBlock,
  type GoalBlock,
  goalPathAt,
  goalVerdict,
  type GoalVerdict,
  type HeadlinesBlock,
  type ListBlock,
  type PhotoPoint,
  type SeriesBlock,
  type TableBlock,
  type Widget,
  type WidgetColor,
} from '@ghostaff/shared';
import { useId } from 'react';
import { Text, type TextProps, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Polyline, Rect, Stop } from 'react-native-svg';
import { formatNumber, highlightedCohort } from '@/components/photo/PhotoView';
import { GaugesChart, ReadingsChart, SpansChart } from '@/components/photo/widget/PanelCharts';
import { shortDate } from '@/lib/format';

// What a widget shows inside its tile (widget-look.md): each kind drawn as the chart chosen for it, in the room its
// size gives, in the tile's own colours. What doesn't fit is cut, never squeezed: a tap opens the whole widget.

type VerdictTone = { mark: string; text: string };

/** The colours a tile draws its content in: ink and muted text, its accent, and the track under a chart. */
export interface Ink {
  ink: string;
  muted: string;
  accent: string;
  /** The accent where it is words. */
  accentText: string;
  track: string;
  /** On a filled tile everything is white: a verdict's own colours would vanish. */
  filled: boolean;
  /** Every widget colour, to tell several things apart in one tile; null on a coloured fill, where all is white. */
  hues: Record<WidgetColor, string> | null;
  /** The app's colours for a goal's verdict on a card: green ahead, orange behind. */
  ahead: VerdictTone;
  behind: VerdictTone;
  /** What a verdict sits on; without it, a tint of its own colour. */
  pill?: string;
}

/**
 * A tile is as big as its cell whatever the phone's text size, as on iOS: its words grow a little and stop before they
 * push each other out. The whole widget, a tap away, grows with the rest of the app.
 */
export const TILE_TEXT_GROWTH = 1.15;

export function Words(props: TextProps) {
  return <Text maxFontSizeMultiplier={TILE_TEXT_GROWTH} {...props} />;
}

const withUnit = (n: number, unit: string | null) => (unit ? `${formatNumber(n)} ${unit}` : formatNumber(n));
const label = (p: PhotoPoint) => (/^\d{4}-\d{2}-\d{2}$/.test(p[0]) ? shortDate(p[0]) : p[0]);
const VERDICT: Record<GoalVerdict, string> = { ahead: 'Por delante', on: 'En la línea', behind: 'Por detrás' };

function Big({ children, ink, size }: { children: string; ink: Ink; size: number }) {
  return (
    <Words className="font-display" style={{ color: ink.ink, fontSize: size, lineHeight: size * 1.1, letterSpacing: -0.5 }} numberOfLines={1} adjustsFontSizeToFit>
      {children}
    </Words>
  );
}

export function Caption({ children, ink, strong }: { children: string; ink: Ink; strong?: boolean }) {
  return (
    <Words className={`text-caption ${strong ? 'font-semibold' : ''}`} style={{ color: strong ? ink.accentText : ink.muted }} numberOfLines={1}>
      {children}
    </Words>
  );
}

function VerdictPill({ verdict, ink }: { verdict: GoalVerdict; ink: Ink }) {
  const tones = verdict === 'on' ? { mark: ink.muted, text: ink.ink } : ink[verdict];
  return (
    <View className="self-start rounded-full px-2 py-0.5" style={{ backgroundColor: ink.pill ?? `${tones.mark}22` }}>
      <Words className="text-caption font-semibold" style={{ color: ink.filled ? '#FFFFFF' : tones.text }}>
        {VERDICT[verdict]}
      </Words>
    </View>
  );
}

/** A unique gradient id for this tile's SVG: two tiles on screen never share one. */
const useGradient = () => `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

/** A line, and under it a fade of its colour when `area`, scaled to the box. */
function LineChart({ values, width, height, ink, area, dot = true, normal }: { values: number[]; width: number; height: number; ink: Ink; area: boolean; dot?: boolean; normal?: [number, number] }) {
  const id = useGradient();
  const pad = 4;
  const lo = Math.min(...values, ...(normal ?? []));
  const hi = Math.max(...values, ...(normal ?? []));
  const n = values.length;
  const x = (i: number) => (n > 1 ? pad + (i / (n - 1)) * (width - 2 * pad) : width / 2);
  const y = (v: number) => (hi === lo ? height / 2 : pad + (1 - (v - lo) / (hi - lo)) * (height - 2 * pad));
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={ink.accent} stopOpacity={0.3} />
          <Stop offset="1" stopColor={ink.accent} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {normal ? <Rect testID="widget-normal" x={0} y={y(normal[1])} width={width} height={Math.max(2, y(normal[0]) - y(normal[1]))} rx={6} fill={ink.accent} fillOpacity={0.12} /> : null}
      {area ? <Path d={`M${x(0)},${height} L${pts.replace(/ /g, ' L')} L${x(n - 1)},${height} Z`} fill={`url(#${id})`} /> : null}
      <Polyline points={pts} fill="none" stroke={ink.accent} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" />
      {dot ? <Circle cx={x(n - 1)} cy={y(values[n - 1]!)} r={4} fill={ink.filled ? ink.accent : '#FFFFFF'} stroke={ink.accent} strokeWidth={2.4} /> : null}
    </Svg>
  );
}

/** Columns, the last (or the marked) one solid and the rest faint. */
function Columns({ values, labels, marked, width, height, ink }: { values: number[]; labels: string[] | null; marked: number[]; width: number; height: number; ink: Ink }) {
  const hi = Math.max(1e-9, ...values);
  const room = labels ? height - 18 : height;
  return (
    <View style={{ width, height }} className="flex-row items-end gap-1.5">
      {values.map((v, i) => (
        <View key={i} className="flex-1 items-center">
          <View testID="widget-column" style={{ width: '100%', height: Math.max(3, (v / hi) * room), borderRadius: 5, backgroundColor: ink.accent, opacity: marked.includes(i) ? 1 : 0.28 }} />
          {labels ? (
            <Words className="mt-0.5 text-caption" style={{ color: marked.includes(i) ? ink.accentText : ink.muted, fontWeight: marked.includes(i) ? '700' : '400' }} numberOfLines={1}>
              {labels[i]}
            </Words>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const share = (g: GoalBlock, v: number) => (g.target === g.base ? 1 : Math.min(1, Math.max(0, (v - g.base) / (g.target - g.base))));

function GoalBody({ b, chart, width, height, ink, small }: { b: GoalBlock; chart: Widget['chart']; width: number; height: number; ink: Ink; small: boolean }) {
  const id = useGradient();
  const now = b.points[b.points.length - 1]!;
  const verdict = goalVerdict(b);
  const done = share(b, now[1]);
  if (chart === 'ring') {
    const size = Math.min(height, small ? width : width * 0.42);
    const stroke = size * 0.13;
    const r = (size - stroke) / 2;
    const circ = 2 * Math.PI * r;
    return (
      <View className="flex-1 flex-row items-center gap-4">
        <Svg width={size} height={size}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={ink.track} strokeWidth={stroke} fill="none" />
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={ink.accent} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${circ * done} ${circ}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </Svg>
        <View className="absolute items-center justify-center" style={{ width: size, height: size }}>
          <Words className="font-display" style={{ color: ink.ink, fontSize: size * 0.22 }}>
            {`${Math.round(done * 100)}%`}
          </Words>
        </View>
        {small ? null : (
          <View className="flex-1 gap-1">
            <Big ink={ink} size={30}>
              {withUnit(now[1], b.unit)}
            </Big>
            <Caption ink={ink}>{`de ${withUnit(b.target, b.unit)} · ${shortDate(b.by)}`}</Caption>
            {verdict ? <VerdictPill verdict={verdict} ink={ink} /> : null}
          </View>
        )}
      </View>
    );
  }
  const head = (
    <View className="flex-row items-end justify-between gap-2">
      <View className="shrink">
        <Big ink={ink} size={small ? 28 : 34}>
          {withUnit(now[1], b.unit)}
        </Big>
        <Caption ink={ink}>{`de ${withUnit(b.target, b.unit)} · ${shortDate(b.by)}`}</Caption>
      </View>
      {verdict && !small ? <VerdictPill verdict={verdict} ink={ink} /> : null}
    </View>
  );
  if (chart === 'figure') {
    return (
      <View className="flex-1 justify-end gap-1.5">
        {head}
        {verdict && small ? <VerdictPill verdict={verdict} ink={ink} /> : null}
      </View>
    );
  }
  if (chart === 'progress') {
    const expected = share(b, goalPathAt(b, now[0]));
    return (
      <View className="flex-1 justify-end">
        {head}
        <View className="mt-3 h-2.5 overflow-hidden rounded-full" style={{ backgroundColor: ink.track }}>
          <View className="h-full rounded-full" style={{ width: `${done * 100}%`, backgroundColor: ink.accent }} />
          <View className="absolute bottom-0 top-0 w-0.5" style={{ left: `${expected * 100}%`, backgroundColor: ink.ink }} />
        </View>
        <View className="mt-1 flex-row justify-between">
          <Caption ink={ink}>{shortDate(b.from)}</Caption>
          <Caption ink={ink}>{shortDate(b.by)}</Caption>
        </View>
      </View>
    );
  }
  // The path: where it has to go, dashed, and where it went, filled under.
  const chartH = Math.max(30, height - 62);
  const t0 = Date.parse(b.from);
  const t1 = Date.parse(b.by);
  const values = [b.base, b.target, ...b.points.map((p) => p[1])];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = 6;
  const x = (day: string) => pad + (t1 > t0 ? ((Date.parse(day) - t0) / (t1 - t0)) * (width - 2 * pad) : 0);
  const y = (v: number) => (hi === lo ? chartH / 2 : pad + (1 - (v - lo) / (hi - lo)) * (chartH - 2 * pad));
  const pts = b.points.map((p) => `${x(p[0])},${y(p[1])}`);
  return (
    <View className="flex-1 justify-between">
      {head}
      <Svg width={width} height={chartH}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={ink.accent} stopOpacity={0.3} />
            <Stop offset="1" stopColor={ink.accent} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Line x1={x(b.from)} y1={y(b.base)} x2={x(b.by)} y2={y(b.target)} stroke={ink.muted} strokeOpacity={0.6} strokeWidth={1.4} strokeDasharray="4 5" />
        <Path d={`M${x(b.points[0]![0])},${chartH} L${pts.join(' L')} L${x(now[0])},${chartH} Z`} fill={`url(#${id})`} />
        <Polyline points={pts.join(' ')} fill="none" stroke={ink.accent} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
        <Circle cx={x(now[0])} cy={y(now[1])} r={5} fill={ink.filled ? ink.accent : '#FFFFFF'} stroke={ink.accent} strokeWidth={2.6} />
        <Circle cx={x(b.by)} cy={y(b.target)} r={4.5} fill="none" stroke={ink.ink} strokeWidth={1.6} />
      </Svg>
    </View>
  );
}

/** The change of a series from its point before, as the figure says it: ▲ 6 %. */
function changeOf(points: PhotoPoint[]): string | null {
  if (points.length < 2) return null;
  const a = points[points.length - 2]![1];
  const b = points[points.length - 1]![1];
  if (a === 0) return null;
  const c = (b - a) / Math.abs(a);
  return `${c >= 0 ? '▲' : '▼'} ${formatNumber(Math.abs(c * 100))} %`;
}

function SeriesBody({ b, chart, width, height, ink, small }: { b: SeriesBlock; chart: Widget['chart']; width: number; height: number; ink: Ink; small: boolean }) {
  const last = b.points[b.points.length - 1]!;
  const change = changeOf(b.points);
  const head = (
    <View>
      <Big ink={ink} size={small ? 28 : 30}>
        {b.said ?? withUnit(last[1], b.unit)}
      </Big>
      {b.note ? <Caption ink={ink}>{b.note}</Caption> : change ? <Caption ink={ink} strong>{change}</Caption> : <Caption ink={ink}>{label(last)}</Caption>}
    </View>
  );
  if (chart === 'figure') return <View className="flex-1 justify-end">{head}</View>;
  const chartH = Math.max(24, height - (small ? 52 : 56));
  // Columns, and a small tile's line, draw only the last stretch, as many points as they have room for; a wide line, all of it.
  const keep = chart === 'bars' ? Math.max(2, Math.floor(width / 14)) : small ? Math.max(2, Math.floor(width / 8)) : b.points.length;
  const points = b.points.slice(-keep);
  return (
    <View className="flex-1 justify-between">
      {head}
      {chart === 'bars' ? (
        <Columns values={points.map((p) => p[1])} labels={null} marked={[points.length - 1]} width={width} height={chartH} ink={ink} />
      ) : (
        <LineChart values={points.map((p) => p[1])} width={width} height={chartH} ink={ink} area={chart === 'area'} dot={!small} normal={b.normal} />
      )}
    </View>
  );
}

function BarsBody({ b, chart, width, height, ink }: { b: BarsBlock; chart: Widget['chart']; width: number; height: number; ink: Ink }) {
  const marked = b.bars.map((x, i) => (x.marked ? i : -1)).filter((i) => i >= 0);
  if (chart === 'horizontal') {
    const hi = Math.max(1e-9, ...b.bars.map((x) => x.value));
    const rows = Math.max(1, Math.floor((height + 6) / 24));
    return (
      <View className="flex-1 justify-center gap-1.5">
        {b.bars.slice(0, rows).map((x, i) => (
          <View key={i} className="flex-row items-center gap-2" style={{ height: 18 }}>
            <Words className="text-caption" style={{ width: width * 0.3, color: x.marked ? ink.accentText : ink.muted, fontWeight: x.marked ? '700' : '400' }} numberOfLines={1}>
              {x.label}
            </Words>
            <View className="h-3 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: ink.track }}>
              <View className="h-full rounded-full" style={{ width: `${(x.value / hi) * 100}%`, backgroundColor: ink.accent, opacity: x.marked || !marked.length ? 1 : 0.45 }} />
            </View>
            <Words className="text-caption font-semibold" style={{ color: ink.ink, minWidth: 34, textAlign: 'right' }} numberOfLines={1}>
              {formatNumber(x.value)}
            </Words>
          </View>
        ))}
      </View>
    );
  }
  return <Columns values={b.bars.map((x) => x.value)} labels={b.bars.map((x) => x.label)} marked={marked.length ? marked : [b.bars.length - 1]} width={width} height={height} ink={ink} />;
}

function CohortsBody({ b, chart, width, height, ink }: { b: CohortsBlock; chart: Widget['chart']; width: number; height: number; ink: Ink }) {
  const top = highlightedCohort(b);
  if (chart === 'heatmap') {
    const periods = Math.max(...b.cohorts.map((c) => c.values.length));
    const labelW = 52;
    const cols = Math.min(periods, Math.max(1, Math.floor((width - labelW) / 22)));
    const rows = Math.min(b.cohorts.length, Math.max(1, Math.floor(height / 20)));
    const all = b.cohorts.flatMap((c) => c.values);
    const hi = Math.max(1e-9, ...all);
    const cell = (width - labelW) / cols - 2;
    return (
      <View className="flex-1 justify-center gap-0.5">
        {b.cohorts.slice(-rows).map((c) => (
          <View key={c.label} className="flex-row items-center gap-0.5">
            <Words className="text-caption" style={{ width: labelW, color: c === top ? ink.accentText : ink.muted, fontWeight: c === top ? '700' : '400' }} numberOfLines={1}>
              {c.label}
            </Words>
            {Array.from({ length: cols }, (_, i) => (
              <View key={i} style={{ width: cell, height: 16, borderRadius: 4, backgroundColor: ink.accent, opacity: c.values[i] === undefined ? 0.06 : 0.12 + 0.88 * (c.values[i]! / hi) }} />
            ))}
          </View>
        ))}
      </View>
    );
  }
  const now = top.values[top.values.length - 1]!;
  const steps = Math.max(...b.cohorts.map((c) => c.values.length));
  const chartH = Math.max(30, height - 52);
  const vals = b.cohorts.flatMap((c) => c.values);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(...vals);
  const x = (i: number) => 4 + (steps > 1 ? (i / (steps - 1)) * (width - 8) : 0);
  const y = (v: number) => (hi === lo ? chartH / 2 : 4 + (1 - (v - lo) / (hi - lo)) * (chartH - 8));
  return (
    <View className="flex-1 justify-between">
      <View>
        <Big ink={ink} size={30}>
          {withUnit(now, b.unit)}
        </Big>
        <Caption ink={ink}>{top.label}</Caption>
      </View>
      <Svg width={width} height={chartH}>
        {b.cohorts.map((c) =>
          c === top ? null : <Polyline key={c.label} points={c.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={ink.muted} strokeOpacity={0.45} strokeWidth={1.4} />,
        )}
        <Polyline points={top.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={ink.accent} strokeWidth={2.8} strokeLinejoin="round" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

function TableBody({ b, width, height, ink }: { b: TableBlock; width: number; height: number; ink: Ink }) {
  const rows = Math.max(1, Math.floor((height - 22) / 22));
  const cols = Math.min(b.header.length, Math.max(2, Math.floor(width / 70)));
  const line = (cells: string[], head: boolean, key: number) => (
    <View key={key} className="flex-row gap-2" style={{ height: head ? 20 : 22, alignItems: 'center', borderTopWidth: head || key === 0 ? 0 : 0.5, borderColor: ink.track }}>
      {cells.slice(0, cols).map((c, i) => (
        <Words key={i} className={head ? 'text-caption font-semibold' : 'text-footnote'} style={{ flex: i === 0 ? 1.4 : 1, color: head ? ink.muted : ink.ink, textAlign: i === 0 ? 'left' : 'right' }} numberOfLines={1}>
          {c}
        </Words>
      ))}
    </View>
  );
  return (
    <View className="flex-1 justify-center">
      {line(b.header, true, -1)}
      {b.rows.slice(0, rows).map((r, i) => line(r, false, i))}
    </View>
  );
}

const STATE_DOT: Record<string, 'solid' | 'ring' | 'cross'> = { done: 'solid', waiting: 'solid', planned: 'ring', failed: 'cross' };

function ListBody({ b, height, ink }: { b: ListBlock; height: number; ink: Ink }) {
  const rows = Math.max(1, Math.floor((height + 6) / 26));
  const more = b.items.length - rows;
  return (
    <View className="flex-1 justify-center gap-1.5">
      {b.items.slice(0, more > 0 ? rows - 1 : rows).map((it, i) => {
        const dot = STATE_DOT[it.state ?? 'planned'];
        return (
          <View key={i} className="flex-row items-center gap-2.5" style={{ height: 20 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot === 'ring' ? 'transparent' : ink.accent, borderWidth: dot === 'ring' ? 1.6 : 0, borderColor: ink.accent, opacity: it.state === 'done' ? 0.45 : 1 }} />
            <Words className="flex-1 text-[15px]" style={{ color: ink.ink, opacity: it.state === 'done' && !ink.filled ? 0.7 : 1, textDecorationLine: it.state === 'done' ? 'line-through' : 'none' }} numberOfLines={1}>
              {it.title}
            </Words>
            {it.detail ? (
              <Words className="max-w-[40%] text-caption" style={{ color: ink.muted }} numberOfLines={1}>
                {it.detail}
              </Words>
            ) : null}
          </View>
        );
      })}
      {more > 0 ? <Caption ink={ink}>{`y ${more + 1} más`}</Caption> : null}
    </View>
  );
}

function HeadlinesBody({ b, height, ink }: { b: HeadlinesBlock; height: number; ink: Ink }) {
  const rows: Array<[string, string]> = (
    [
      ['Hizo', b.did],
      ['Encontró', b.found],
      ['Cambia', b.changes],
    ] as Array<[string, string | null]>
  ).filter((r): r is [string, string] => !!r[1]);
  const lines = Math.max(1, Math.floor(height / rows.length / 19) - 1);
  return (
    <View className="flex-1 justify-center gap-2">
      {rows.map(([k, v]) => (
        <View key={k}>
          <Words className="text-caption font-semibold" style={{ color: ink.accentText }}>
            {k}
          </Words>
          <Words className="text-footnote" style={{ color: ink.ink }} numberOfLines={lines}>
            {v}
          </Words>
        </View>
      ))}
    </View>
  );
}

/** The inside of a tile, below its name: `width` × `height` of room. */
export function WidgetBody({ widget, width, height, ink }: { widget: Widget; width: number; height: number; ink: Ink }) {
  const small = widget.size === 'small';
  const { block: b, chart } = widget;
  if (width <= 0 || height <= 0) return null;
  switch (b.kind) {
    case 'goal':
      return <GoalBody b={b} chart={chart} width={width} height={height} ink={ink} small={small} />;
    case 'figure': {
      const up = (b.change ?? 0) >= 0;
      return (
        <View className="flex-1 justify-end">
          <Big ink={ink} size={small ? 30 : 36}>
            {withUnit(b.value, b.unit)}
          </Big>
          {b.change !== null ? <Caption ink={ink} strong>{`${up ? '▲' : '▼'} ${formatNumber(Math.abs(b.change * 100))} %${b.period ? ` ${b.period}` : ''}`}</Caption> : b.period ? <Caption ink={ink}>{b.period}</Caption> : null}
        </View>
      );
    }
    case 'series':
      return <SeriesBody b={b} chart={chart} width={width} height={height} ink={ink} small={small} />;
    case 'bars':
      return <BarsBody b={b} chart={chart} width={width} height={height} ink={ink} />;
    case 'cohorts':
      return <CohortsBody b={b} chart={chart} width={width} height={height} ink={ink} />;
    case 'table':
      return <TableBody b={b} width={width} height={height} ink={ink} />;
    case 'list':
      return <ListBody b={b} height={height} ink={ink} />;
    case 'headlines':
      return <HeadlinesBody b={b} height={height} ink={ink} />;
    case 'gauges':
      return <GaugesChart b={b} width={width} height={height} ink={ink} />;
    case 'readings':
      return <ReadingsChart b={b} height={height} ink={ink} />;
    case 'spans':
      return <SpansChart b={b} width={width} height={height} ink={ink} />;
  }
}

