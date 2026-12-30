import type { BarsBlock, CohortsBlock, FigureBlock, SeriesBlock, TableBlock, Widget } from '@ghostaff/shared';
import { View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { formatNumber, highlightedCohort } from '@/components/photo/PhotoView';
import { Columns, LineChart } from '@/components/photo/widget/charts';
import { Big, Caption, changeWords, type Ink, insetOf, pointLabel, withUnit, Words } from '@/components/photo/widget/kit';

// The tiles that are a number or a chart (widget-look.md): a figure, a series, bars, a table and cohorts, each drawn as
// the chart chosen for it in the room its size gives. What an agent adds to them shows where it is (widget-content.md):
// a figure's history under it, a series' period before behind it, a table as a ranking.

export function FigureBody({ b, width, height, ink, small }: { b: FigureBlock; width: number; height: number; ink: Ink; small: boolean }) {
  const said = b.change !== null ? `${changeWords(b.change)}${b.period ? ` ${b.period}` : ''}` : b.period;
  const head = (
    <View>
      <Big ink={ink} size={small ? 30 : 36}>
        {withUnit(b.value, b.unit)}
      </Big>
      {said ? (
        <Caption ink={ink} strong={b.change !== null}>
          {said}
        </Caption>
      ) : null}
    </View>
  );
  const chartH = height - (small ? 54 : 60);
  if (!b.points || chartH < 24) return <View className="flex-1 justify-end">{head}</View>;
  return (
    <View className="flex-1 justify-between">
      {head}
      <View testID="widget-history">
        <LineChart values={b.points.map((p) => p[1])} width={width} height={chartH} ink={ink} area dot={!small} />
      </View>
    </View>
  );
}

/** How the last of a series stands against what it is compared with: the same point of the period before, or the point before it. */
function seriesChange(b: SeriesBlock): { fraction: number; against: string | null } | null {
  const last = b.points[b.points.length - 1]![1];
  const before = b.previous ? b.previous[b.previous.length - 1] : b.points[b.points.length - 2]?.[1];
  if (before === undefined || before === 0) return null;
  return {
    fraction: (last - before) / Math.abs(before),
    against: b.previous ? `antes ${withUnit(before, b.unit)}` : null,
  };
}

export function SeriesBody({ b, chart, width, height, ink, small }: { b: SeriesBlock; chart: Widget['chart']; width: number; height: number; ink: Ink; small: boolean }) {
  const last = b.points[b.points.length - 1]!;
  const change = seriesChange(b);
  const head = (
    <View>
      <Big ink={ink} size={small ? 28 : 30}>
        {b.said ?? withUnit(last[1], b.unit)}
      </Big>
      {b.note ? (
        <Caption ink={ink}>{b.note}</Caption>
      ) : change ? (
        <View className="flex-row items-center gap-1.5">
          <Caption ink={ink} strong>
            {changeWords(change.fraction)}
          </Caption>
          {change.against && !small ? <Caption ink={ink}>{change.against}</Caption> : null}
        </View>
      ) : (
        <Caption ink={ink}>{pointLabel(last)}</Caption>
      )}
    </View>
  );
  if (chart === 'figure') return <View className="flex-1 justify-end">{head}</View>;
  // Columns, and a small tile's line, draw only the last stretch, as many points as they have room for; a wide line, all of it.
  const keep = chart === 'bars' ? Math.max(2, Math.floor(width / 14)) : small ? Math.max(2, Math.floor(width / 8)) : b.points.length;
  const points = b.points.slice(-keep);
  const axis = !small && points.length > 1;
  const chartH = Math.max(24, height - (small ? 52 : 56) - (axis ? 16 : 0));
  return (
    <View className="flex-1 justify-between">
      {head}
      <View>
        {chart === 'bars' ? (
          <Columns values={points.map((p) => p[1])} labels={null} marked={[points.length - 1]} width={width} height={chartH} ink={ink} />
        ) : (
          <LineChart values={points.map((p) => p[1])} previous={b.previous?.slice(-keep)} normal={b.normal} width={width} height={chartH} ink={ink} area={chart === 'area'} dot={!small} />
        )}
        {axis ? (
          <View className="flex-row justify-between" style={{ height: 16 }}>
            <Caption ink={ink}>{pointLabel(points[0]!)}</Caption>
            <Caption ink={ink}>{pointLabel(last)}</Caption>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function BarsBody({ b, chart, width, height, ink }: { b: BarsBlock; chart: Widget['chart']; width: number; height: number; ink: Ink }) {
  const marked = b.bars.map((x, i) => (x.marked ? i : -1)).filter((i) => i >= 0);
  if (chart === 'horizontal') {
    const hi = Math.max(1e-9, ...b.bars.map((x) => x.value));
    const rows = Math.max(1, Math.floor((height + 6) / 24));
    return (
      <View className="flex-1 justify-center gap-1.5">
        {b.bars.slice(0, rows).map((x, i) => (
          <View key={i} className="flex-row items-center gap-2" style={{ height: 18 }}>
            <Words
              className="text-caption"
              style={{
                width: width * 0.3,
                color: x.marked ? ink.accentText : ink.muted,
                fontWeight: x.marked ? '700' : '400',
              }}
              numberOfLines={1}
            >
              {x.label}
            </Words>
            <View className="h-3 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: ink.track }}>
              <View
                className="h-full rounded-full"
                style={{
                  width: `${(x.value / hi) * 100}%`,
                  backgroundColor: ink.accent,
                  opacity: x.marked || !marked.length ? 1 : 0.45,
                }}
              />
            </View>
            <Words className="text-caption font-semibold" style={{ color: ink.ink, minWidth: 34, textAlign: 'right' }} numberOfLines={1}>
              {formatNumber(x.value)}
            </Words>
          </View>
        ))}
      </View>
    );
  }
  // What the agent marked says its value over it; where the rest stand is the line of their mean.
  return (
    <Columns
      values={b.bars.map((x) => x.value)}
      labels={b.bars.map((x) => x.label)}
      marked={marked.length ? marked : [b.bars.length - 1]}
      width={width}
      height={height}
      ink={ink}
      average={b.bars.length > 2}
      valueWords={marked.length ? (v) => withUnit(v, b.unit) : undefined}
    />
  );
}

/** A heat map's cell says its number once it is this wide. */
const CELL_WITH_NUMBER = 28;

export function CohortsBody({ b, chart, width, height, ink }: { b: CohortsBlock; chart: Widget['chart']; width: number; height: number; ink: Ink }) {
  const top = highlightedCohort(b);
  if (chart === 'heatmap') {
    const periods = Math.max(...b.cohorts.map((c) => c.values.length));
    const labelW = 52;
    const cols = Math.min(periods, Math.max(1, Math.floor((width - labelW) / 22)));
    const rows = Math.min(b.cohorts.length, Math.max(1, Math.floor(height / 20)));
    const all = b.cohorts.flatMap((c) => c.values);
    const hi = Math.max(1e-9, ...all);
    const cell = (width - labelW) / cols - 2;
    // On a fill the cells are white, and nothing written on them would read.
    const numbers = cell >= CELL_WITH_NUMBER && !ink.filled;
    return (
      <View className="flex-1 justify-center gap-0.5">
        {b.cohorts.slice(-rows).map((c) => (
          <View key={c.label} className="flex-row items-center gap-0.5">
            <Words
              className="text-caption"
              style={{
                width: labelW,
                color: c === top ? ink.accentText : ink.muted,
                fontWeight: c === top ? '700' : '400',
              }}
              numberOfLines={1}
            >
              {c.label}
            </Words>
            {Array.from({ length: cols }, (_, i) => {
              const v = c.values[i];
              const strength = v === undefined ? 0.06 : 0.12 + 0.88 * (v / hi);
              return (
                <View key={i} className="items-center justify-center" style={{ width: cell, height: 16 }}>
                  <View
                    className="absolute inset-0"
                    style={{
                      borderRadius: 4,
                      backgroundColor: ink.accent,
                      opacity: strength,
                    }}
                  />
                  {numbers && v !== undefined ? (
                    <Words
                      testID="widget-cohort-value"
                      style={{
                        fontSize: 12,
                        lineHeight: 14,
                        fontWeight: '600',
                        color: strength > 0.7 ? (ink.onAccent ?? '#FFFFFF') : ink.ink,
                      }}
                      numberOfLines={1}
                    >
                      {formatNumber(Math.round(v))}
                    </Words>
                  ) : null}
                </View>
              );
            })}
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
        {b.cohorts.map((c) => (c === top ? null : <Polyline key={c.label} points={c.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={ink.muted} strokeOpacity={0.45} strokeWidth={1.4} />))}
        <Polyline points={top.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={ink.accent} strokeWidth={2.8} strokeLinejoin="round" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** A table with a column to measure by: each row its place, its name, its bar and its figure, and how it moved. */
function Ranking({ b, measure, width, height, ink }: { b: TableBlock; measure: NonNullable<TableBlock['measure']>; width: number; height: number; ink: Ink }) {
  const rows = Math.max(1, Math.floor(height / 26));
  const hi = Math.max(1e-9, ...measure.values);
  // A ranking is by its figure, whatever order the agent wrote the rows in.
  const ranked = b.rows.map((r, at) => ({ r, at })).sort((x, y) => measure.values[y.at]! - measure.values[x.at]! || x.at - y.at);
  return (
    <View className="flex-1 justify-center">
      {ranked.slice(0, rows).map(({ r, at }, i) => {
        const moved = b.delta?.values[at];
        return (
          <View key={i} testID="widget-ranking-row" className="flex-row items-center gap-2" style={{ height: 26 }}>
            <View
              className="items-center justify-center rounded-md"
              style={{
                width: 18,
                height: 18,
                // On a fill the accent is white, as the words are: every place sits on the same soft dark.
                backgroundColor: ink.filled ? insetOf(ink) : i === 0 ? ink.accent : ink.track,
              }}
            >
              <Words
                style={{
                  fontSize: 12,
                  lineHeight: 14,
                  fontWeight: '700',
                  color: i === 0 && !ink.filled ? (ink.onAccent ?? '#FFFFFF') : ink.ink,
                }}
              >
                {String(i + 1)}
              </Words>
            </View>
            <Words className="flex-1 text-footnote" style={{ color: ink.ink, fontWeight: i === 0 ? '600' : '400' }} numberOfLines={1}>
              {r[0]}
            </Words>
            <View
              className="overflow-hidden rounded-full"
              style={{
                width: width * 0.16,
                height: 6,
                backgroundColor: ink.track,
              }}
            >
              <View
                className="h-full rounded-full"
                style={{
                  width: `${(measure.values[at]! / hi) * 100}%`,
                  backgroundColor: ink.accent,
                  opacity: i === 0 ? 1 : 0.55,
                }}
              />
            </View>
            <Words className="text-footnote font-semibold" style={{ color: ink.ink, minWidth: 40, textAlign: 'right' }} numberOfLines={1}>
              {formatNumber(measure.values[at]!)}
            </Words>
            {moved !== undefined ? (
              <Words
                className="text-caption font-semibold"
                style={{
                  color: moved >= 0 ? ink.accentText : ink.muted,
                  minWidth: 48,
                  textAlign: 'right',
                }}
                numberOfLines={1}
              >
                {changeWords(moved)}
              </Words>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

export function TableBody({ b, width, height, ink }: { b: TableBlock; width: number; height: number; ink: Ink }) {
  // What the database holds may come from a newer engine: a column that doesn't match its rows is not drawn from.
  if (b.measure && b.measure.values.length === b.rows.length) return <Ranking b={b} measure={b.measure} width={width} height={height} ink={ink} />;
  const rows = Math.max(1, Math.floor((height - 22) / 22));
  const cols = Math.min(b.header.length, Math.max(2, Math.floor(width / 70)));
  const line = (cells: string[], head: boolean, key: number) => (
    <View
      key={key}
      className="flex-row gap-2"
      style={{
        height: head ? 20 : 22,
        alignItems: 'center',
        borderTopWidth: head || key === 0 ? 0 : 0.5,
        borderColor: ink.track,
      }}
    >
      {cells.slice(0, cols).map((c, i) => (
        <Words
          key={i}
          className={head ? 'text-caption font-semibold' : 'text-footnote'}
          style={{
            flex: i === 0 ? 1.4 : 1,
            color: head ? ink.muted : ink.ink,
            textAlign: i === 0 ? 'left' : 'right',
          }}
          numberOfLines={1}
        >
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
