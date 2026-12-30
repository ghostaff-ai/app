import { type GoalBlock, goalPace, goalPathAt, goalVerdict, type Widget } from '@ghostaff/shared';
import { View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Polyline, Stop } from 'react-native-svg';
import { formatNumber } from '@/components/photo/PhotoView';
import { Big, Caption, type Ink, StatCell, useGradient, VerdictPill, withUnit, Words } from '@/components/photo/widget/kit';
import { shortDate } from '@/lib/format';

// A goal in its tile (widget-look.md): as its path, a ring, a bar or the figure alone. The path also says where it
// ends at this pace and, with room, what it gains a day against what it needs (widget-content.md).

const share = (g: GoalBlock, v: number) => (g.target === g.base ? 1 : Math.min(1, Math.max(0, (v - g.base) / (g.target - g.base))));

/** A pace as a figure: «187/día». */
const perDay = (n: number) => `${formatNumber(n)}/día`;

/** How far the stats under the path push the chart up. */
const STATS_HEIGHT = 56;

export function GoalBody({ b, chart, width, height, ink, size }: { b: GoalBlock; chart: Widget['chart']; width: number; height: number; ink: Ink; size: Widget['size'] }) {
  const id = useGradient();
  const small = size === 'small';
  const now = b.points[b.points.length - 1]!;
  const verdict = goalVerdict(b);
  const done = share(b, now[1]);
  if (chart === 'ring') {
    const ring = Math.min(height, small ? width : width * 0.42);
    const stroke = ring * 0.13;
    const r = (ring - stroke) / 2;
    const circ = 2 * Math.PI * r;
    return (
      <View className="flex-1 flex-row items-center gap-4">
        <Svg width={ring} height={ring}>
          <Circle cx={ring / 2} cy={ring / 2} r={r} stroke={ink.track} strokeWidth={stroke} fill="none" />
          <Circle cx={ring / 2} cy={ring / 2} r={r} stroke={ink.accent} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${circ * done} ${circ}`} transform={`rotate(-90 ${ring / 2} ${ring / 2})`} />
        </Svg>
        <View className="absolute items-center justify-center" style={{ width: ring, height: ring }}>
          <Words className="font-display" style={{ color: ink.ink, fontSize: ring * 0.22 }}>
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
  // The path: where it has to go, dashed; where it went, filled under; and from there, dotted, where it ends at this pace.
  const pace = goalPace(b);
  const ahead = pace && pace.daysLeft > 0 ? pace : null;
  const stats = size === 'large' && ahead ? ahead : null;
  const chartH = Math.max(30, height - 62 - (stats ? STATS_HEIGHT : 0));
  const t0 = Date.parse(b.from);
  const t1 = Date.parse(b.by);
  // The scale is the goal's own: a forecast far past it (two good days at the start) is drawn at the chart's edge, not
  // allowed to flatten everything else.
  const values = [b.base, b.target, ...b.points.map((p) => p[1])];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = 6;
  const x = (day: string) => pad + (t1 > t0 ? ((Date.parse(day) - t0) / (t1 - t0)) * (width - 2 * pad) : 0);
  const y = (v: number) => (hi === lo ? chartH / 2 : pad + (1 - (v - lo) / (hi - lo)) * (chartH - 2 * pad));
  const forecastAt = ahead ? Math.min(hi, Math.max(lo, ahead.forecast)) : 0;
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
        {ahead ? <Line testID="widget-forecast" x1={x(now[0])} y1={y(now[1])} x2={x(b.by)} y2={y(forecastAt)} stroke={ink.accent} strokeWidth={2.2} strokeDasharray="0.1 6" strokeLinecap="round" /> : null}
        <Polyline points={pts.join(' ')} fill="none" stroke={ink.accent} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
        <Circle cx={x(now[0])} cy={y(now[1])} r={5} fill={ink.filled ? ink.accent : '#FFFFFF'} stroke={ink.accent} strokeWidth={2.6} />
        {ahead ? <Circle cx={x(b.by)} cy={y(forecastAt)} r={3} fill={ink.accent} /> : null}
        <Circle cx={x(b.by)} cy={y(b.target)} r={4.5} fill="none" stroke={ink.ink} strokeWidth={1.6} />
      </Svg>
      {stats ? (
        <View className="flex-row gap-2" style={{ height: STATS_HEIGHT - 8 }}>
          <StatCell ink={ink} value={perDay(stats.perDay)} label="ritmo actual" />
          <StatCell ink={ink} value={perDay(Math.max(0, stats.neededPerDay ?? 0))} label="hace falta" />
          <StatCell ink={ink} value={withUnit(stats.forecast, b.unit)} label={`previsto ${shortDate(b.by)}`} />
        </View>
      ) : null}
    </View>
  );
}
