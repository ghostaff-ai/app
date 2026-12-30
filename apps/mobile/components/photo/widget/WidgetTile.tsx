import { type BlockKind, type Widget, WIDGET_COLORS, type WidgetColor } from '@ghostaff/shared';
import { useId } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { ChartBar, ChartLine, Hash, Icon, type IconComponent, ListBullets, Newspaper, PushPin, Table, Target, UsersThree } from '@/components/icons';
import { verdictTones } from '@/components/photo/verdict';
import { useAround } from '@/components/photo/widget/kit';
import { type Ink, TILE_TEXT_GROWTH, tileAside, WidgetBody } from '@/components/photo/widget/WidgetBody';
import { mutedOnWash, PALETTES, usePalette, WIDGET_GLOW, WIDGET_TONES } from '@/lib/theme';

// One widget as a tile (widget-look.md): its frame in its style — Claro, a card with its colour as an accent; Tinte,
// a wash of its colour; Color, filled with its gradient and a soft glow — its icon and name, and its chart inside.

const KIND_ICON: Record<BlockKind, IconComponent> = {
  goal: Target,
  figure: Hash,
  series: ChartLine,
  headlines: Newspaper,
  list: ListBullets,
  bars: ChartBar,
  table: Table,
  cohorts: UsersThree,
  gauges: Target,
  readings: ListBullets,
  spans: ChartBar,
};

const huesOf = (scheme: 'light' | 'dark') => Object.fromEntries(WIDGET_COLORS.map((k) => [k, WIDGET_TONES[scheme][k].accent])) as Record<WidgetColor, string>;

/** The colours a widget is drawn in, for the phone's light or dark. */
export function useWidgetInk(widget: Pick<Widget, 'style' | 'color'>): Ink & { background: 'card' | 'wash' | 'fill'; from: string; to: string; shadow: string; onAccent: string } {
  const c = usePalette();
  const scheme = c === PALETTES.dark ? 'dark' : 'light';
  const tones = WIDGET_TONES[scheme][widget.color];
  if (widget.style === 'fill') {
    // On «tinta», nearly black, colours still tell things apart: the ones of the dark theme. On any other fill, all white.
    const night = widget.color === 'ink';
    const over = night ? PALETTES.dark : c;
    return { ink: '#FFFFFF', muted: '#FFFFFF', accent: '#FFFFFF', accentText: '#FFFFFF', pill: 'rgba(0,0,0,0.2)', track: 'rgba(255,255,255,0.26)', filled: true, hues: night ? huesOf('dark') : null, ahead: verdictTones(over, 'ahead'), behind: verdictTones(over, 'behind'), background: 'fill', from: tones.fill[0], to: tones.fill[1], shadow: tones.shadow, onAccent: '#FFFFFF' };
  }
  // After dark the accents are light: what sits on them is the page's colour, not white.
  const onAccent = c === PALETTES.dark ? c.surface : '#FFFFFF';
  const common = { onAccent, ink: c.ink, muted: c.muted, accent: tones.accent, accentText: tones.text, track: c.sunk, filled: false, hues: huesOf(scheme), ahead: verdictTones(c, 'ahead'), behind: verdictTones(c, 'behind'), shadow: c === PALETTES.dark ? '#000000' : '#16151E' };
  if (widget.style === 'tint') return { ...common, muted: mutedOnWash(c), pill: c.card, track: `${tones.accent}26`, background: 'wash', from: tones.wash[0], to: tones.wash[1] };
  return { ...common, background: 'card', from: c.card, to: c.card };
}

/** The tile's ground: its gradient, and on a filled one a glow in the corner. */
function Ground({ from, to, glow, width, height }: { from: string; to: string; glow: boolean; width: number; height: number }) {
  const id = `t${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
      <Defs>
        <LinearGradient id={`${id}l`} x1="0" y1="0" x2="0.8" y2="1">
          <Stop offset="0" stopColor={from} />
          <Stop offset="1" stopColor={to} />
        </LinearGradient>
        <RadialGradient id={`${id}r`} cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={WIDGET_GLOW} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={width} height={height} fill={`url(#${id}l)`} />
      {glow ? <Circle cx={width - 24} cy={10} r={Math.min(width, height) * 0.55} fill={`url(#${id}r)`} /> : null}
    </Svg>
  );
}

const PAD = 14;
const HEADER = 24;
/** Between the name and what it shows. */
const GAP = 6;

export function WidgetTile({ widget, width, height }: { widget: Widget; width: number; height: number }) {
  const ink = useWidgetInk(widget);
  const filled = ink.background === 'fill';
  const aside = tileAside(widget, useAround());
  return (
    <View
      testID="widget-tile"
      accessibilityLabel={widget.name}
      style={{
        width,
        height,
        borderRadius: 22,
        shadowColor: ink.shadow,
        shadowOpacity: filled ? 0.32 : 0.08,
        shadowRadius: filled ? 14 : 10,
        shadowOffset: { width: 0, height: filled ? 8 : 4 },
        elevation: filled ? 6 : 2,
      }}
    >
      <View style={{ flex: 1, borderRadius: 22, overflow: 'hidden', padding: PAD }}>
        {width > 0 ? <Ground from={ink.from} to={ink.to} glow={filled} width={width} height={height} /> : null}
        <View className="flex-row items-center gap-1.5" style={{ height: HEADER }}>
          <View className="h-[18px] w-[18px] items-center justify-center rounded-md" style={{ backgroundColor: filled ? 'rgba(255,255,255,0.24)' : ink.accent }}>
            <Icon icon={KIND_ICON[widget.block.kind]} size={12} color={ink.onAccent} weight="bold" />
          </View>
          <Text maxFontSizeMultiplier={TILE_TEXT_GROWTH} className="flex-1 text-footnote font-semibold" style={{ color: ink.muted }} numberOfLines={1}>
            {widget.name}
          </Text>
          {aside ? (
            <Text testID="widget-aside" maxFontSizeMultiplier={TILE_TEXT_GROWTH} className="max-w-[55%] text-caption font-semibold" style={{ color: ink.accentText }} numberOfLines={1}>
              {aside}
            </Text>
          ) : null}
          {widget.pinned ? <Icon icon={PushPin} size={13} color={filled ? '#FFFFFF' : ink.accent} weight="fill" /> : null}
        </View>
        <View style={{ flex: 1, marginTop: GAP }}>
          <WidgetBody widget={widget} width={width - 2 * PAD} height={height - 2 * PAD - HEADER - GAP} ink={ink} />
        </View>
      </View>
    </View>
  );
}
