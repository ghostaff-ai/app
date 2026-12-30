import type { Gauge, GaugesBlock, Reading, ReadingsBlock, SpansBlock, Tone } from '@ghostaff/shared';
import { View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { formatNumber } from '@/components/photo/PhotoView';
import { Caption, type Ink, Words } from '@/components/photo/widget/WidgetBody';

// The pieces of a daily panel (widget-look.md): measures as rings, what each is made of as rows, and a stretch of time
// split in stages. Drawn in a tile and, with more room, in the widget opened whole.

/** A tone's colour; on a coloured fill everything is white. */
function toneColor(ink: Ink, tone: Tone | null, otherwise: string): string {
  if (!ink.hues || !tone || tone === 'normal') return otherwise;
  return tone === 'good' ? ink.ahead.mark : ink.behind.mark;
}

function Ring({ g, size, ink, fallback }: { g: Gauge; size: number; ink: Ink; fallback: string }) {
  const stroke = Math.max(5, size * 0.09);
  const r = (size - stroke) / 2;
  const around = 2 * Math.PI * r;
  const filled = g.value === null ? 0 : Math.min(1, g.value / g.max);
  const color = toneColor(ink, g.tone, (g.color && ink.hues?.[g.color]) || fallback);
  const said = g.value === null ? '—' : (g.text ?? formatNumber(g.value));
  // Long words («7 h 20») get smaller, so the ring never touches them.
  const font = size * Math.min(0.3, 1.25 / Math.max(3, said.length + (g.unit && g.value !== null ? 1 : 0)));
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={ink.track} strokeWidth={stroke} fill="none" />
        {filled > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${around * filled} ${around}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ) : null}
      </Svg>
      <View className="flex-row items-baseline">
        <Words className="font-display" style={{ color: g.value === null ? ink.muted : ink.ink, fontSize: font, letterSpacing: -0.5 }} numberOfLines={1}>
          {said}
        </Words>
        {g.unit && g.value !== null ? (
          <Words className="font-display" style={{ color: ink.muted, fontSize: font * 0.6 }}>
            {g.unit}
          </Words>
        ) : null}
      </View>
    </View>
  );
}

const LABEL = 17;

export function GaugesChart({ b, width, height, ink }: { b: GaugesBlock; width: number; height: number; ink: Ink }) {
  // Where three don't fit legibly, the first says it all; a tap shows the rest.
  const shown = b.gauges.slice(0, Math.max(1, Math.floor(width / 88)));
  // What an empty ring is waiting for is always said, even where it leaves less room for the rings.
  const details = shown.some((g) => g.detail && (g.value === null || height >= 110));
  const cell = width / shown.length;
  const size = Math.min(cell - 14, height - LABEL * (details ? 2 : 1) - 4, 190);
  return (
    <View className="flex-1 flex-row items-center">
      {shown.map((g, i) => (
        <View key={i} className="flex-1 items-center" accessible accessibilityLabel={`${g.label}: ${g.value === null ? 'sin datos' : `${g.text ?? formatNumber(g.value)}${g.unit ? ` ${g.unit}` : ''}`}${g.detail ? `, ${g.detail}` : ''}`}>
          <Ring g={g} size={size} ink={ink} fallback={ink.accent} />
          <Words className="mt-1 text-caption font-semibold" style={{ color: ink.ink, lineHeight: LABEL - 1 }} numberOfLines={1}>
            {g.label}
          </Words>
          {details ? <Caption ink={ink}>{g.detail ?? ' '}</Caption> : null}
        </View>
      ))}
    </View>
  );
}

const ROW = 26;
/** How tall a widget opened whole draws all its rows. */
export const readingsHeight = (b: ReadingsBlock) => b.readings.length * 34 + (b.against ? 22 : 0);

const LEVEL_WORDS = ['bajo', 'medio', 'bueno'] as const;
const MOVE_WORDS = { up: 'sube', down: 'baja', same: 'igual' } as const;
const TONE_WORDS: Record<Tone, string> = { good: ', bien', normal: '', watch: ', atención' };

function saidOf(r: Reading): string {
  const level = r.level ? `, nivel ${LEVEL_WORDS[r.level - 1]}` : '';
  const move = r.move ? `, ${MOVE_WORDS[r.move]}${r.tone ? TONE_WORDS[r.tone] : ''}` : '';
  return `${r.label}: ${r.value}${level}${move}`;
}

/** Three marks, the one it falls in lit: orange, grey or green. */
function Level({ level, ink }: { level: 1 | 2 | 3; ink: Ink }) {
  const lit = level === 2 ? ink.muted : toneColor(ink, level === 3 ? 'good' : 'watch', ink.accent);
  return (
    <View className="flex-row gap-0.5">
      {[1, 2, 3].map((k) => (
        <View key={k} style={{ width: 16, height: 4, borderRadius: 2, backgroundColor: k === level ? lit : ink.track }} />
      ))}
    </View>
  );
}

function Move({ move, tone, ink }: { move: NonNullable<Reading['move']>; tone: Tone | null; ink: Ink }) {
  const color = toneColor(ink, tone, ink.muted);
  return (
    <Svg width={10} height={10}>
      {move === 'same' ? <Circle cx={5} cy={5} r={2.6} fill={color} /> : <Path d={move === 'up' ? 'M5 1.5 L9 8 L1 8 Z' : 'M5 8.5 L9 2 L1 2 Z'} fill={color} />}
    </Svg>
  );
}

export function ReadingsChart({ b, height, ink }: { b: ReadingsBlock; height: number; ink: Ink }) {
  const foot = b.against && height >= b.readings.length * ROW + 20;
  const room = height - (foot ? 20 : 0);
  const rows = b.readings.slice(0, Math.max(1, Math.floor(room / ROW)));
  const tall = Math.min(40, room / rows.length);
  return (
    <View className="flex-1 justify-center">
      {rows.map((r, i) => (
        <View key={i} accessible accessibilityLabel={saidOf(r)} className="flex-row items-center" style={{ height: tall, borderTopWidth: i ? 0.5 : 0, borderColor: ink.track }}>
          <Words className="flex-1 text-footnote" style={{ color: ink.ink }} numberOfLines={1}>
            {r.label}
          </Words>
          {r.level ? <Level level={r.level} ink={ink} /> : null}
          <Words className="ml-3 font-display text-[16px]" style={{ color: ink.ink, fontVariant: ['tabular-nums'], minWidth: 62, textAlign: 'right' }} numberOfLines={1}>
            {r.value}
          </Words>
          {/* Always as wide, so every value ends in the same place. */}
          <View className="ml-1.5 w-2.5 items-center">{r.move ? <Move move={r.move} tone={r.tone} ink={ink} /> : null}</View>
        </View>
      ))}
      {foot ? <Caption ink={ink}>{`▲▼ ${b.against}`}</Caption> : null}
    </View>
  );
}

const clock = (minute: number) => {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Each lane a row, its spans laid along the time; thin risers join one stage to the next. */
export function SpansChart({ b, width, height, ink }: { b: SpansBlock; width: number; height: number; ink: Ink }) {
  const total = b.spans.reduce((sum, s) => sum + s.minutes, 0);
  const from = Number(b.start.slice(0, 2)) * 60 + Number(b.start.slice(3));
  const details = b.lanes.some((l) => l.detail) && width >= 260;
  const left = 66;
  const right = details ? 72 : 0;
  const w = width - left - right;
  const h = height - 18;
  const lane = h / b.lanes.length;
  const bar = Math.min(26, lane * 0.62);
  const x = (minute: number) => (minute / total) * w;
  const y = (l: number) => l * lane + (lane - bar) / 2;
  let at = 0;
  const placed = b.spans.map((s) => {
    const p = { ...s, at };
    at += s.minutes;
    return p;
  });
  // Deeper lanes are stronger: the eye reads the depth of the night.
  const strength = (l: number) => (b.lanes.length > 1 ? 0.4 + (0.6 * l) / (b.lanes.length - 1) : 1);
  return (
    <View className="flex-1" accessible accessibilityLabel={`${b.lanes.map((l) => (l.detail ? `${l.label}: ${l.detail}` : l.label)).join('; ')}. De ${b.start} a ${clock(from + total)}`}>
      <View className="flex-row" style={{ height: h }}>
        <View style={{ width: left }}>
          {b.lanes.map((l) => (
            <View key={l.label} style={{ height: lane }} className="justify-center">
              <Caption ink={ink}>{l.label}</Caption>
            </View>
          ))}
        </View>
        <Svg width={w} height={h}>
          {b.lanes.map((l, i) => (
            <Line key={l.label} x1={0} x2={w} y1={(i + 0.5) * lane} y2={(i + 0.5) * lane} stroke={ink.track} strokeWidth={1} />
          ))}
          {placed.slice(1).map((s, i) => (
            <Line key={i} x1={x(s.at)} x2={x(s.at)} y1={y(placed[i]!.lane) + bar / 2} y2={y(s.lane) + bar / 2} stroke={ink.accent} strokeOpacity={0.35} strokeWidth={1} />
          ))}
          {placed.map((s, i) => (
            <Rect key={i} x={x(s.at)} y={y(s.lane)} width={Math.max(1.5, x(s.minutes))} height={bar} rx={Math.min(4, x(s.minutes) / 2)} fill={ink.accent} fillOpacity={strength(s.lane)} />
          ))}
        </Svg>
        {details ? (
          <View style={{ width: right }}>
            {b.lanes.map((l) => (
              <View key={l.label} style={{ height: lane }} className="items-end justify-center">
                <Words className="text-caption font-semibold" style={{ color: ink.ink }} numberOfLines={1}>
                  {l.detail ?? ''}
                </Words>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <View className="flex-row justify-between" style={{ marginLeft: left, marginRight: right }}>
        <Caption ink={ink}>{b.start}</Caption>
        <Caption ink={ink}>{clock(from + total)}</Caption>
      </View>
    </View>
  );
}
