import { View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Polyline, Rect, Stop } from 'react-native-svg';
import { type Ink, useGradient, Words } from '@/components/photo/widget/kit';

// The small charts a tile draws (widget-look.md, widget-content.md), each scaled to the box it is given.

/**
 * A line, and under it a fade of its colour when `area`, scaled to the box. `previous`, one value per point, is the
 * period before: a faint dashed line on the same scale.
 */
export function LineChart({
  values,
  previous,
  normal,
  width,
  height,
  ink,
  area,
  dot = true,
}: {
  values: number[];
  previous?: number[];
  /** What is usual, low to high: a band behind the line. */
  normal?: [number, number];
  width: number;
  height: number;
  ink: Ink;
  area: boolean;
  dot?: boolean;
}) {
  const id = useGradient();
  const pad = 4;
  const all = [...values, ...(previous ?? []), ...(normal ?? [])];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const n = values.length;
  const x = (i: number) => (n > 1 ? pad + (i / (n - 1)) * (width - 2 * pad) : width / 2);
  const y = (v: number) => (hi === lo ? height / 2 : pad + (1 - (v - lo) / (hi - lo)) * (height - 2 * pad));
  const line = (vs: number[]) => vs.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const pts = line(values);
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={ink.accent} stopOpacity={0.3} />
          <Stop offset="1" stopColor={ink.accent} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {normal ? <Rect testID="widget-normal" x={0} y={y(normal[1])} width={width} height={Math.max(2, y(normal[0]) - y(normal[1]))} rx={6} fill={ink.accent} fillOpacity={0.12} /> : null}
      {previous ? <Polyline testID="widget-previous" points={line(previous)} fill="none" stroke={ink.muted} strokeOpacity={0.7} strokeWidth={1.6} strokeDasharray="3 4" strokeLinejoin="round" /> : null}
      {area ? <Path d={`M${x(0)},${height} L${pts.replace(/ /g, ' L')} L${x(n - 1)},${height} Z`} fill={`url(#${id})`} /> : null}
      <Polyline points={pts} fill="none" stroke={ink.accent} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" />
      {dot ? <Circle cx={x(n - 1)} cy={y(values[n - 1]!)} r={4} fill={ink.filled ? ink.accent : '#FFFFFF'} stroke={ink.accent} strokeWidth={2.4} /> : null}
    </Svg>
  );
}

/**
 * Columns, the marked ones solid and the rest faint. `average` draws where their mean falls, and `valueWords` writes a
 * marked column's value over it.
 */
export function Columns({
  values,
  labels,
  marked,
  width,
  height,
  ink,
  average = false,
  valueWords,
}: {
  values: number[];
  labels: string[] | null;
  marked: number[];
  width: number;
  height: number;
  ink: Ink;
  average?: boolean;
  valueWords?: (v: number) => string;
}) {
  const hi = Math.max(1e-9, ...values);
  const foot = labels ? 18 : 0;
  const room = height - foot - (valueWords ? 16 : 0);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return (
    <View style={{ width, height }} className="flex-row items-end gap-1.5">
      {average ? (
        <View
          testID="widget-average"
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: foot + (mean / hi) * room,
            borderTopWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: ink.muted,
            opacity: 0.55,
          }}
        />
      ) : null}
      {values.map((v, i) => {
        const on = marked.includes(i);
        return (
          <View key={i} className="flex-1 items-center">
            {valueWords && on ? (
              // Wider than its column, which a value would not fit in.
              <Words
                className="text-caption font-bold"
                style={{
                  color: ink.accentText,
                  height: 16,
                  width: 64,
                  textAlign: 'center',
                }}
                numberOfLines={1}
              >
                {valueWords(v)}
              </Words>
            ) : null}
            <View
              testID="widget-column"
              style={{
                width: '100%',
                height: Math.max(3, (v / hi) * room),
                borderRadius: 5,
                backgroundColor: ink.accent,
                opacity: on ? 1 : 0.28,
              }}
            />
            {labels ? (
              <Words
                className="mt-0.5 text-caption"
                style={{
                  color: on ? ink.accentText : ink.muted,
                  fontWeight: on ? '700' : '400',
                }}
                numberOfLines={1}
              >
                {labels[i]}
              </Words>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** Done of a total, a segment each while they are few enough to count at a glance; a bar past that. */
export function Segments({ done, total, ink, height = 6, width, track = ink.track }: { done: number; total: number; ink: Ink; height?: number; width?: number; /** What isn't done yet: the tile's track, or another where it sits on a box of that colour. */ track?: string }) {
  const label = `${done} de ${total}`;
  if (total > 12) {
    return (
      <View
        accessible
        accessibilityLabel={label}
        style={{
          width,
          height,
          borderRadius: height / 2,
          backgroundColor: track,
          overflow: 'hidden',
        }}
      >
        <View
          style={{
            width: `${(done / total) * 100}%`,
            height,
            borderRadius: height / 2,
            backgroundColor: ink.accent,
          }}
        />
      </View>
    );
  }
  return (
    <View accessible accessibilityLabel={label} className="flex-row" style={{ width, gap: width ? 2 : 3 }}>
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          testID={i < done ? 'widget-segment-done' : 'widget-segment'}
          style={{
            flex: 1,
            height,
            borderRadius: height / 2,
            backgroundColor: i < done ? ink.accent : track,
          }}
        />
      ))}
    </View>
  );
}
