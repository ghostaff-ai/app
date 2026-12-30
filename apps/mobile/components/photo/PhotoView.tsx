import {
  type AgentPhoto,
  type BarsBlock,
  type Block,
  type CohortsBlock,
  type FigureBlock,
  type GoalBlock,
  goalVerdict,
  type GoalVerdict,
  type HeadlinesBlock,
  type ListBlock,
  type ListItem,
  type GaugesBlock,
  type ListItemState,
  type PhotoPoint,
  type ReadingsBlock,
  type SeriesBlock,
  type SpansBlock,
  type TableBlock,
} from '@ghostaff/shared';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { type LayoutChangeEvent, Pressable, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { verdictTones } from '@/components/photo/verdict';
import { GaugesChart, ReadingsChart, readingsHeight, SpansChart } from '@/components/photo/widget/PanelCharts';
import { useWidgetInk } from '@/components/photo/widget/WidgetTile';
import { TableGrid } from '@/components/TableGrid';
import { shortTime } from '@/lib/chat';
import { shortDate } from '@/lib/format';
import { tap } from '@/lib/haptics';
import { useIsDesktop } from '@/lib/layout';
import { usePalette } from '@/lib/theme';

// An agent's photo on its page (docs/plans/ongoing/agent-photo.md): the
// blocks it keeps, each drawn by one of the app's own pieces. The agent only
// chooses which and gives the data; every word here is drawn as text. The
// same pieces draw a decision's blocks and those in an agent's message
// (sede-and-trays.md, decision 7).

/** A number the Spanish way, one decimal under 100: 31,5; 12.840. */
export function formatNumber(n: number): string {
  return n.toLocaleString('es-ES', { maximumFractionDigits: Math.abs(n) < 100 ? 1 : 0 });
}

const withUnit = (n: number, unit: string | null) => (unit ? `${formatNumber(n)} ${unit}` : formatNumber(n));

/** A point's day as the axis says it; a label stays as it is. */
const pointLabel = (p: PhotoPoint) => (/^\d{4}-\d{2}-\d{2}$/.test(p[0]) ? shortDate(p[0]) : p[0]);

const VERDICTS: Record<GoalVerdict, string> = { ahead: 'Por encima del camino', on: 'En la línea', behind: 'Por debajo del camino' };

/**
 * What the blocks sit on: a card on a page, or sunk inside a message's bubble, which is
 * itself the colour of a card.
 */
const Surface = createContext<'card' | 'sunk'>('card');

export const BlockSurface = Surface.Provider;

const useSurface = () => (useContext(Surface) === 'sunk' ? 'bg-sunk' : 'bg-card');

function Card({ children, testID, label }: { children: ReactNode; testID?: string; label?: string }) {
  const bg = useSurface();
  return (
    <View testID={testID} className={`mb-2.5 rounded-2xl ${bg} px-4 py-3.5`} accessible={label ? true : undefined} accessibilityLabel={label}>
      {children}
    </View>
  );
}

/** The width a chart has to draw in, once laid out. */
function useWidth(): [number, (e: LayoutChangeEvent) => void] {
  const [w, setW] = useState(0);
  return [w, (e) => setW(Math.round(e.nativeEvent.layout.width))];
}

function Pill({ verdict }: { verdict: GoalVerdict }) {
  const c = usePalette();
  const tones = verdict === 'on' ? { mark: c.muted, text: c.ink } : verdictTones(c, verdict);
  // On a sunk card a tint of the colour leaves its words too faint: the page's card holds them instead.
  const backgroundColor = useContext(Surface) === 'sunk' ? c.card : `${tones.mark}26`;
  return (
    <View className="rounded-full px-2.5 py-1" style={{ backgroundColor }}>
      <Text className="text-caption font-semibold" style={{ color: tones.text }}>
        {VERDICTS[verdict]}
      </Text>
    </View>
  );
}

const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

function GoalView({ b }: { b: GoalBlock }) {
  const c = usePalette();
  const [w, onLayout] = useWidth();
  const verdict = goalVerdict(b);
  const now = b.points[b.points.length - 1]!;
  const h = 110;
  const pad = 6;
  const values = [b.base, b.target, ...b.points.map((p) => p[1])];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const t0 = dayMs(b.from);
  const t1 = dayMs(b.by);
  const x = (day: string) => pad + ((dayMs(day) - t0) / (t1 - t0)) * (w - 2 * pad);
  const y = (v: number) => (hi === lo ? h / 2 : pad + (1 - (v - lo) / (hi - lo)) * (h - 2 * pad - 14));
  const line = verdictTones(c, verdict).mark;
  return (
    <Card testID="photo-goal">
      <View className="flex-row items-start justify-between">
        <View className="mr-2 flex-1">
          <Text className="text-footnote text-muted">{b.title}</Text>
          <Text className="font-display text-title text-ink">{withUnit(now[1], b.unit)}</Text>
        </View>
        {verdict ? <Pill verdict={verdict} /> : null}
      </View>
      <View onLayout={onLayout} style={{ height: h, marginTop: 6 }}>
        {w > 0 ? (
          <Svg width={w} height={h}>
            <Line x1={x(b.from)} y1={y(b.base)} x2={x(b.by)} y2={y(b.target)} stroke={c.muted} strokeWidth={1.4} strokeDasharray="4 4" />
            <Circle cx={x(b.by)} cy={y(b.target)} r={4} fill="none" stroke={c.ink} strokeWidth={1.6} />
            <Polyline points={b.points.map((p) => `${x(p[0])},${y(p[1])}`).join(' ')} fill="none" stroke={line} strokeWidth={2.6} strokeLinejoin="round" />
            <Circle cx={x(now[0])} cy={y(now[1])} r={4} fill={line} />
            <SvgText x={pad} y={h - 2} fontSize={12} fill={c.muted}>
              {shortDate(b.from)}
            </SvgText>
            <SvgText x={w - pad} y={h - 2} fontSize={12} fill={c.muted} textAnchor="end">
              {shortDate(b.by)}
            </SvgText>
          </Svg>
        ) : null}
      </View>
      <Text className="mt-1 text-caption text-muted">
        Meta: {withUnit(b.target, b.unit)} el {shortDate(b.by)}.
      </Text>
    </Card>
  );
}

function FigureView({ b }: { b: FigureBlock }) {
  const c = usePalette();
  const bg = useSurface();
  const up = (b.change ?? 0) >= 0;
  return (
    <View testID="photo-figure" className={`flex-1 rounded-2xl ${bg} px-4 py-3.5`}>
      <Text className="text-caption text-muted" numberOfLines={2}>
        {b.title}
      </Text>
      <Text className="font-display text-title2 text-ink">{withUnit(b.value, b.unit)}</Text>
      {b.change !== null ? (
        <Text className="text-caption font-semibold" style={{ color: up ? c.okText : c.waitingText }}>
          {up ? '↑' : '↓'} {formatNumber(Math.abs(b.change * 100))} %{b.period ? ` ${b.period}` : ''}
        </Text>
      ) : b.period ? (
        <Text className="text-caption text-muted">{b.period}</Text>
      ) : null}
    </View>
  );
}

function SeriesView({ b }: { b: SeriesBlock }) {
  const c = usePalette();
  const [w, onLayout] = useWidth();
  const h = 96;
  const pad = 4;
  const vals = b.points.map((p) => p[1]);
  const lo = b.shape === 'bars' ? Math.min(0, ...vals) : Math.min(...vals);
  const hi = Math.max(...vals);
  const y = (v: number) => (hi === lo ? h / 2 : pad + (1 - (v - lo) / (hi - lo)) * (h - 2 * pad - 14));
  const n = b.points.length;
  const step = n > 1 ? (w - 2 * pad) / (b.shape === 'bars' ? n : n - 1) : 0;
  const last = b.points[n - 1]!;
  return (
    <Card testID="photo-series">
      <View className="flex-row items-baseline justify-between">
        <Text className="mr-2 flex-1 text-footnote text-muted">{b.title}</Text>
        <Text className="font-display-medium text-title3 text-ink">{b.said ?? withUnit(last[1], b.unit)}</Text>
      </View>
      <View onLayout={onLayout} style={{ height: h, marginTop: 6 }}>
        {w > 0 ? (
          <Svg width={w} height={h}>
            {b.shape === 'bars'
              ? b.points.map((p, i) => (
                  <Rect key={i} x={pad + i * step + step * 0.15} y={y(p[1])} width={step * 0.7} height={Math.max(1, y(lo) - y(p[1]))} rx={3} fill={c.mark} fillOpacity={i === n - 1 ? 1 : 0.28} />
                ))
              : [
                  <Polyline key="l" points={b.points.map((p, i) => `${pad + i * step},${y(p[1])}`).join(' ')} fill="none" stroke={c.mark} strokeWidth={2.2} strokeLinejoin="round" />,
                  <Circle key="c" cx={pad + (n - 1) * step} cy={y(last[1])} r={3.5} fill={c.mark} />,
                ]}
            <SvgText x={pad} y={h - 2} fontSize={12} fill={c.muted}>
              {pointLabel(b.points[0]!)}
            </SvgText>
            <SvgText x={w - pad} y={h - 2} fontSize={12} fill={c.muted} textAnchor="end">
              {pointLabel(last)}
            </SvgText>
          </Svg>
        ) : null}
      </View>
    </Card>
  );
}

function HeadlinesView({ b }: { b: HeadlinesBlock }) {
  const rows: Array<[string, string | null]> = [
    ['Hizo', b.did],
    ['Encontró', b.found],
    ['Cambia', b.changes],
  ];
  return (
    <Card testID="photo-headlines">
      {b.headline ? <Text className="mb-2 font-display text-title3 text-ink">{b.headline}</Text> : null}
      {b.stats?.length ? (
        <View className="mb-2 flex-row gap-4">
          {b.stats.map((s, i) => (
            <View key={i} className="shrink">
              <Text className="font-display text-title3 text-ink">{s.value}</Text>
              <Text className="text-caption text-muted">{s.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {rows
        .filter((r): r is [string, string] => !!r[1])
        .map(([label, said], i) => (
          <View key={label} className={`flex-row py-1.5 ${i > 0 || b.headline || b.stats?.length ? 'border-t border-line' : ''}`}>
            <Text className="w-[72px] pt-0.5 text-caption font-semibold text-muted">{label}</Text>
            <Text className="flex-1 text-base leading-[21px] text-ink">{said}</Text>
          </View>
        ))}
    </Card>
  );
}

/** What a list's item says under its title: its detail, who asks for it, how far along it is and the day it is due. */
const listItemUnder = (it: ListItem): string =>
  [it.detail, it.by ? `Lo pide ${it.by}` : null, it.progress ? `${it.progress[0]} de ${it.progress[1]}` : null, it.due ? shortDate(it.due) : null].filter(Boolean).join(' · ');

const STATES: Record<ListItemState, string> = { waiting: 'Te espera', done: 'Hecho', planned: 'Previsto', failed: 'Falló' };

function ListView({ b }: { b: ListBlock }) {
  const c = usePalette();
  const tone = (s: ListItemState) => (s === 'waiting' ? c.waitingText : s === 'done' ? c.okText : s === 'failed' ? c.noText : c.muted);
  return (
    <Card testID="photo-list">
      <Text className="mb-1 text-footnote text-muted">{b.title}</Text>
      {b.items.map((it, i) => (
        <View key={i} className={`flex-row items-center py-2 ${i > 0 ? 'border-t border-line' : ''}`}>
          <View className="mr-2 flex-1">
            <Text className="text-base text-ink">{it.title}</Text>
            {listItemUnder(it) ? <Text className="text-footnote text-muted">{listItemUnder(it)}</Text> : null}
          </View>
          {it.state ? (
            <Text className="text-caption font-semibold" style={{ color: tone(it.state) }}>
              {STATES[it.state]}
            </Text>
          ) : null}
        </View>
      ))}
    </Card>
  );
}

/** Two figures side by side; every other block on its own row. */
type Row = { kind: 'figures'; figures: FigureBlock[] } | { kind: 'block'; block: Exclude<Block, FigureBlock> };

export function photoRows(blocks: Block[]): Row[] {
  const rows: Row[] = [];
  for (const b of blocks) {
    const last = rows[rows.length - 1];
    if (b.kind === 'figure') {
      if (last?.kind === 'figures' && last.figures.length < 2) last.figures.push(b);
      else rows.push({ kind: 'figures', figures: [b] });
    } else rows.push({ kind: 'block', block: b });
  }
  return rows;
}

/**
 * One block on its own, full width: a proposal's, a decision's, a message's. A kind this app doesn't know draws nothing.
 * `marked` is what a screen reader says of a marked bar (on a decision, the one the agent proposes).
 */
export function BlockView({ block, marked = 'la resaltada' }: { block: Block; marked?: string }) {
  switch (block.kind) {
    case 'figure':
      return (
        <View className="mb-2.5 flex-row">
          <FigureView b={block} />
        </View>
      );
    case 'goal':
      return <GoalView b={block} />;
    case 'series':
      return <SeriesView b={block} />;
    case 'headlines':
      return <HeadlinesView b={block} />;
    case 'list':
      return <ListView b={block} />;
    case 'bars':
      return <BarsView b={block} marked={marked} />;
    case 'table':
      return <TableView b={block} />;
    case 'cohorts':
      return <CohortsView b={block} />;
    case 'gauges':
    case 'readings':
    case 'spans':
      return <PanelView b={block} />;
    default:
      return null;
  }
}

/** Rings, rows and stages: the same pieces as in their tiles, with room for all of them. */
function PanelView({ b }: { b: GaugesBlock | ReadingsBlock | SpansBlock }) {
  const [w, onLayout] = useWidth();
  const ink = useWidgetInk({ style: 'plain', color: b.look?.color ?? 'blue' });
  const height = b.kind === 'gauges' ? 150 : b.kind === 'readings' ? readingsHeight(b) : 240;
  return (
    <Card testID={`block-${b.kind}`}>
      <Text accessibilityRole="header" className="mb-2 text-footnote font-semibold text-ink">
        {b.title}
      </Text>
      <View onLayout={onLayout} style={{ height }}>
        {w <= 0 ? null : b.kind === 'gauges' ? (
          <GaugesChart b={b} width={w} height={height} ink={ink} />
        ) : b.kind === 'readings' ? (
          <ReadingsChart b={b} height={height} ink={ink} />
        ) : (
          <SpansChart b={b} width={w} height={height} ink={ink} />
        )}
      </View>
    </Card>
  );
}

/** An amount the Spanish way with its cents: bars compare prices, where 4,25 and 4,20 differ. */
const amount = (n: number, unit: string | null) => {
  const s = n.toLocaleString('es-ES', { maximumFractionDigits: 2 });
  return unit ? `${s} ${unit}` : s;
};

/** A few values side by side; a marked bar is solid, as a series marks its last point, the rest a tint of it. */
function BarsView({ b, marked }: { b: BarsBlock; marked: string }) {
  const top = Math.max(...b.bars.map((x) => x.value), 0);
  return (
    <Card testID="block-bars">
      <Text accessibilityRole="header" className="mb-2 text-footnote font-semibold text-ink">
        {b.title}
      </Text>
      <View className="gap-2">
        {b.bars.map((x, i) => (
          <View
            key={i}
            className="flex-row items-center"
            accessible
            accessibilityLabel={`${x.label}: ${amount(x.value, b.unit)}${x.marked ? `, ${marked}` : ''}`}
          >
            <Text className={`w-[96px] text-footnote ${x.marked ? 'font-semibold text-ink' : 'text-muted'}`} numberOfLines={2}>
              {x.label}
            </Text>
            <View className="mx-2 h-3 flex-1 justify-center">
              <View
                className={`h-3 rounded ${x.marked ? 'bg-mark' : 'bg-mark opacity-[0.28]'}`}
                style={{ width: `${top > 0 ? Math.max(2, (x.value / top) * 100) : 2}%` }}
              />
            </View>
            {/* A fixed width, so every track is as long and the bars compare. */}
            <Text
              className={`w-[72px] text-right text-footnote ${x.marked ? 'font-semibold text-ink' : 'text-muted'}`}
              style={{ fontVariant: ['tabular-nums'] }}
              numberOfLines={1}
            >
              {amount(x.value, b.unit)}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function TableView({ b }: { b: TableBlock }) {
  return (
    <Card testID="block-table">
      <Text accessibilityRole="header" className="mb-2 text-footnote font-semibold text-ink">
        {b.title}
      </Text>
      <TableGrid header={b.header} rows={b.rows} labels={b.rows.map((r) => r.map((cell, j) => `${b.header[j] ?? ''}: ${cell || '—'}`).join(', '))} />
    </Card>
  );
}

/** The cohort that is marked: the one the agent names, else the newest. */
export const highlightedCohort = (b: CohortsBlock) => b.cohorts.find((c) => c.label === b.highlight) ?? b.cohorts[b.cohorts.length - 1]!;

/** «mes 3», or «3» when the agent didn't say what a step is. */
const step = (b: CohortsBlock, i: number) => (b.period ? `${b.period} ${i}` : String(i));

/**
 * Cohorts as lines, one per cohort, from period 0: the highlighted one marked and on top, the
 * rest muted, with the label of the highlighted and of the oldest where their lines end.
 */
function CohortsView({ b }: { b: CohortsBlock }) {
  const c = usePalette();
  const [w, onLayout] = useWidth();
  const h = 132;
  const pad = 4;
  const room = 84; // for the labels at the lines' ends
  const top = highlightedCohort(b);
  const oldest = b.cohorts[0]!;
  const steps = Math.max(...b.cohorts.map((x) => x.values.length));
  const vals = b.cohorts.flatMap((x) => x.values);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(...vals);
  const x = (i: number) => pad + (steps > 1 ? (i / (steps - 1)) * (w - 2 * pad - room) : 0);
  const y = (v: number) => (hi === lo ? h / 2 : pad + (1 - (v - lo) / (hi - lo)) * (h - 2 * pad - 14));
  const end = (v: number[]) => ({ x: x(v.length - 1), y: y(v[v.length - 1]!) });
  const labelled = top === oldest ? [top] : [oldest, top];
  // Two labels on top of each other (ends close in both x and y): the highlighted one moves a line away, inside the drawing.
  const ys = labelled.map((k) => end(k.values).y + 4);
  const ends = labelled.map((k) => end(k.values).x);
  if (ys.length === 2 && Math.abs(ends[0]! - ends[1]!) < 60 && Math.abs(ys[0]! - ys[1]!) < 14) ys[1] = ys[0]! + (ys[1]! >= ys[0]! && ys[0]! + 14 <= h - 18 ? 14 : -14);
  const inside = (v: number) => Math.min(h - 18, Math.max(12, v));
  const now = top.values[top.values.length - 1]!;
  const said = b.cohorts.map((k) => `${k.label}, ${step(b, k.values.length - 1)}: ${withUnit(k.values[k.values.length - 1]!, b.unit)}`).join('; ');
  const line = (k: CohortsBlock['cohorts'][number], i: number) => (
    <Polyline
      key={i}
      points={k.values.map((v, j) => `${x(j)},${y(v)}`).join(' ')}
      fill="none"
      stroke={k === top ? c.mark : c.muted}
      strokeOpacity={k === top ? 1 : 0.4}
      strokeWidth={k === top ? 2.6 : 1.5}
      strokeLinejoin="round"
    />
  );
  return (
    <Card testID="block-cohorts" label={`${b.title}. ${said}`}>
      <View className="flex-row items-baseline justify-between">
        <Text className="mr-2 flex-1 text-footnote text-muted">{b.title}</Text>
        <Text className="font-display-medium text-title3 text-ink">{withUnit(now, b.unit)}</Text>
      </View>
      <Text className="text-caption text-muted">
        {top.label}, {step(b, top.values.length - 1)}
      </Text>
      <View testID="block-cohorts-chart" onLayout={onLayout} style={{ height: h, marginTop: 6 }}>
        {w > 0 ? (
          <Svg width={w} height={h}>
            {b.cohorts.map((k, i) => (k === top ? null : line(k, i)))}
            {/* A cohort of one period has no line to draw yet: its dot. */}
            {b.cohorts.map((k, i) => (k === top || k.values.length > 1 ? null : <Circle key={`d${i}`} cx={x(0)} cy={y(k.values[0]!)} r={2.5} fill={c.muted} fillOpacity={0.6} />))}
            {line(top, -1)}
            <Circle cx={end(top.values).x} cy={end(top.values).y} r={3.5} fill={c.mark} />
            {labelled.map((k, i) => (
              <SvgText key={k.label} x={end(k.values).x + 6} y={inside(ys[i]!)} fontSize={12} fill={k === top ? c.ink : c.muted} fontWeight={k === top ? '600' : '400'}>
                {k.label}
              </SvgText>
            ))}
            <SvgText x={pad} y={h - 2} fontSize={12} fill={c.muted}>
              {step(b, 0)}
            </SvgText>
            {steps > 1 ? (
              <SvgText x={x(steps - 1)} y={h - 2} fontSize={12} fill={c.muted} textAnchor="end">
                {step(b, steps - 1)}
              </SvgText>
            ) : null}
          </Svg>
        ) : null}
      </View>
    </Card>
  );
}

/**
 * A widget a person may change: held, it offers what can be done with it (on a computer, where nothing is
 * held, clicked). `changing` while its agent is at it.
 */
function Held({ block, onHold, changing, className, children }: { block: Block; onHold: (b: Block) => void; changing: boolean; className?: string; children: ReactNode }) {
  const desktop = useIsDesktop();
  const open = () => onHold(block);
  return (
    <Pressable
      testID="widget"
      onLongPress={() => {
        tap();
        open();
      }}
      onPress={desktop ? open : undefined}
      delayLongPress={350}
      accessibilityHint="Mantén pulsado para cambiarlo o archivarlo"
      accessibilityActions={[{ name: 'longpress', label: 'Opciones del widget' }]}
      onAccessibilityAction={open}
      className={className}
    >
      {({ pressed }) => (
        <View className="grow" style={{ opacity: changing ? 0.45 : pressed ? 0.75 : 1 }}>
          {/* A figure fills its half of a row with flex-1: in a column that is a height of nothing. */}
          {className ? <View className="grow flex-row">{children}</View> : children}
          {changing ? <Text className="-mt-1 mb-2.5 ml-1 text-caption text-ink">Cambiándolo…</Text> : null}
        </View>
      )}
    </Pressable>
  );
}

export function PhotoView({
  photo,
  agentName,
  onHold,
  changing,
}: {
  photo: AgentPhoto;
  agentName: string;
  /** Where the person may change them (Widgets.tsx): holding one says which. */
  onHold?: (block: Block) => void;
  changing?: (block: Block) => boolean;
}) {
  const held = (block: Block, key: number, drawn: ReactNode, className?: string) =>
    onHold ? (
      <Held key={key} block={block} onHold={onHold} changing={changing?.(block) ?? false} className={className}>
        {drawn}
      </Held>
    ) : (
      drawn
    );
  // A proposal it couldn't draw is the agent's to fix (photo_write, or its next run's prompt, tells it), not a block missing here.
  const skipped = photo.skipped.filter((s) => s.index >= 0).length;
  return (
    <View testID="agent-photo">
      {photoRows(photo.blocks).map((r, i) =>
        r.kind === 'figures' ? (
          <View key={i} className="mb-2.5 flex-row gap-2.5">
            {r.figures.map((f, j) => held(f, j, <FigureView key={j} b={f} />, 'flex-1'))}
            {r.figures.length === 1 ? <View className="flex-1" /> : null}
          </View>
        ) : (
          held(r.block, i, <BlockView key={i} block={r.block} />)
        ),
      )}
      {photo.blocks.length ? (
        <Text className="ml-1 text-caption text-muted">
          Actualizada por {agentName}, {shortTime(photo.updatedAt)}.
          {skipped ? ` ${skipped === 1 ? 'Un widget no se puede' : `${skipped} widgets no se pueden`} dibujar.` : ''}
        </Text>
      ) : null}
      {photo.error ? <Text className="ml-1 mt-1 text-caption text-muted">No he podido leer su última versión: {photo.error}</Text> : null}
    </View>
  );
}
