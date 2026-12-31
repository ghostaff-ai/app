import type { AgentRun, GoalVerdict, PhotoPoint, WidgetColor } from '@ghostaff/shared';
import { createContext, useContext, useId } from 'react';
import { Text, type TextProps, View } from 'react-native';
import { formatNumber } from '@/components/photo/PhotoView';
import { shortDate } from '@/lib/format';

// What every tile's inside is made of (widget-look.md, widget-content.md): the colours it is drawn in, its words at a
// size that stays inside its cell, and what the page around knows that a widget tells (its agent's runs, what waits).

type VerdictTone = { mark: string; text: string };

/** The colours a tile draws its content in: ink and muted text, its accent, and the track under a chart. */
export interface Ink {
  ink: string;
  muted: string;
  accent: string;
  /** The accent where it is words. */
  accentText: string;
  /** What is written on the accent: white by day, the page's colour after dark, when accents are light. */
  onAccent?: string;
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

export const withUnit = (n: number, unit: string | null) => (unit ? `${formatNumber(n)} ${unit}` : formatNumber(n));

/** A point's day as an axis says it; a label stays as it is. */
export const pointLabel = (p: PhotoPoint) => (/^\d{4}-\d{2}-\d{2}$/.test(p[0]) ? shortDate(p[0]) : p[0]);

/** A change as a figure says it: ▲ 6 %. */
export const changeWords = (fraction: number) => `${fraction >= 0 ? '▲' : '▼'} ${formatNumber(Math.abs(fraction * 100))} %`;

export function Big({ children, ink, size }: { children: string; ink: Ink; size: number }) {
  return (
    <Words
      className="font-display"
      style={{
        color: ink.ink,
        fontSize: size,
        lineHeight: size * 1.1,
        letterSpacing: -0.5,
      }}
      numberOfLines={1}
      adjustsFontSizeToFit
    >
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

/** A small heading inside a tile: «TE ESPERA», «HIZO». */
export function Label({ children, color }: { children: string; color: string }) {
  return (
    <Words className="text-caption font-bold" style={{ color, letterSpacing: 0.6, textTransform: 'uppercase' }} numberOfLines={1}>
      {children}
    </Words>
  );
}

/** What a tile's parts sit on, a step apart from its ground: a soft dark on a fill, the track on a card. */
export const insetOf = (ink: Ink) => (ink.filled ? 'rgba(0,0,0,0.18)' : ink.track);

/** The ground of what sits on a box drawn with `insetOf`: a chip, what is left of a progress. */
export const onInsetOf = (ink: Ink, card: string) => (ink.filled ? 'rgba(255,255,255,0.22)' : (ink.pill ?? card));

/** One number with what it counts, in a cell of its own. */
export function StatCell({ value, label, ink, color }: { value: string; label: string; ink: Ink; color?: string }) {
  return (
    <View className="flex-1 rounded-xl px-2.5 py-1.5" style={{ backgroundColor: insetOf(ink) }}>
      <Words className="font-display text-[17px] leading-[22px]" style={{ color: color ?? ink.ink }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Words>
      <Words className="text-caption" style={{ color: ink.muted }} numberOfLines={1}>
        {label}
      </Words>
    </View>
  );
}

const VERDICT: Record<GoalVerdict, string> = {
  ahead: 'Por delante',
  on: 'En la línea',
  behind: 'Por detrás',
};

export function VerdictPill({ verdict, ink }: { verdict: GoalVerdict; ink: Ink }) {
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
export const useGradient = () => `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

/** What the page around a widget knows and the widget tells: its agent's last runs, what waits for you from it, when it next starts. */
export interface WidgetAround {
  /** The agent's last runs that ended, newest first. */
  runs: AgentRun[];
  /** How many decisions of its agent wait for the person. */
  waiting: number;
  nextRun: Date | null;
}

export const NOTHING_AROUND: WidgetAround = {
  runs: [],
  waiting: 0,
  nextRun: null,
};
const Around = createContext<WidgetAround>(NOTHING_AROUND);

/** Around an agent's widgets; a widget drawn elsewhere (a preview) tells only what its block says. */
export const WidgetAroundProvider = Around.Provider;
export const useAround = () => useContext(Around);
