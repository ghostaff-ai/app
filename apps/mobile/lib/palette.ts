// The app's colours and faces as plain values, read by Tailwind's config (in
// Node) and by lib/theme.ts (in the app).
// docs/plans/ongoing/app-design.md, decisions 21–22: by day a calm desk, ink
// and greys tinted toward the ghost's violet; after dark a night studio, deep
// ink with the ghost glowing. The app follows the phone. Orange only for what
// waits for you, green only for earned autonomy, red only for errors and for a
// date that has passed (plan-tab-v2.md, Jaime 2026-12-19).

export type Palette = {
  surface: string;
  card: string;
  sunk: string;
  /** What sits above a sunk track: the chosen segment of a segmented control. */
  raised: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  /** Text and spinners on an accent background. */
  onAccent: string;
  ok: string;
  no: string;
  waiting: string;
  /** The same green, red and orange where they are words, legible at any size (`TEXT_COLORS`). */
  okText: string;
  noText: string;
  waitingText: string;
  /** Text on the orange: a badge's count, «Te espera». */
  onWaiting: string;
  /** A date that has passed on what isn't done (Plan's «vencida»): text and its clock, never a fill. */
  late: string;
  /** Your own message bubble. */
  mine: string;
  /** Secondary text inside your bubble. */
  mineMuted: string;
  /** A quote inside your bubble. */
  mineSunk: string;
  /** The other side's message bubble. */
  theirs: string;
  /** The chat's accent: links, the send button, the ghost's voice. */
  chatAccent: string;
  /** The same violet where it is words. */
  chatAccentText: string;
  /** Text and icons on the chat's accent. */
  onChatAccent: string;
  /** What a drawing points at: the last bar, the one the agent proposes. Ink, or a coloured card's own tone. */
  mark: string;
  /** Read receipts. */
  read: string;
  /** Under every word written straight on a chat's wallpaper: nearly solid, so it reads over any photo. */
  chip: string;
};

export const LIGHT: Palette = {
  surface: '#F3F3F7',
  card: '#FFFFFF',
  sunk: '#E9E8F0',
  raised: '#FFFFFF',
  ink: '#16151E',
  muted: '#686678',
  line: '#E1E0E9',
  accent: '#16151E',
  onAccent: '#FFFFFF',
  ok: '#2F7D4F',
  no: '#A23B2C',
  waiting: '#D9622B',
  okText: '#277649',
  noText: '#A23B2C',
  waitingText: '#B44503',
  onWaiting: '#16151E',
  late: '#B3261E',
  mine: '#E4DFFB',
  mineMuted: '#5D5581',
  mineSunk: '#D6CFF6',
  theirs: '#FFFFFF',
  chatAccent: '#4B3FC7',
  chatAccentText: '#4B3FC7',
  onChatAccent: '#FFFFFF',
  mark: '#16151E',
  read: '#3D7BF0',
  chip: 'rgba(255,255,255,0.92)',
};

export const DARK: Palette = {
  surface: '#0C0D13',
  card: '#171922',
  sunk: '#23252F',
  raised: '#3A3D4B',
  ink: '#ECEDF3',
  muted: '#8C8FA0',
  line: '#262833',
  accent: '#ECEDF3',
  onAccent: '#0C0D13',
  ok: '#3A9A62',
  no: '#C4503F',
  waiting: '#FF8A4C',
  okText: '#43A26A',
  noText: '#F57C68',
  waitingText: '#FF8A4C',
  onWaiting: '#16151E',
  late: '#FF7B6E',
  mine: '#352F63',
  mineMuted: '#A9A3D6',
  mineSunk: '#2A2550',
  theirs: '#1C1E29',
  chatAccent: '#8F84FF',
  chatAccentText: '#9992FF',
  onChatAccent: '#16151E',
  mark: '#ECEDF3',
  read: '#6AA8FF',
  chip: 'rgba(28,30,41,0.96)',
};

export type Scheme = 'light' | 'dark';

export const PALETTES: Record<Scheme, Palette> = { light: LIGHT, dark: DARK };

/**
 * The widgets' own colours (widget-look.md): violet, blue, teal, pink, sky and ink, never the orange, green or red
 * that say «te espera», autonomy and errors. Each with its accent (Claro) and that accent's tone for words, its wash
 * (Tinte, from its colour to the card) and its fill (Color, a gradient dark enough for small white words, and the
 * shadow it casts).
 */
export type WidgetHue = 'violet' | 'blue' | 'teal' | 'pink' | 'sky' | 'ink';

export interface WidgetTones {
  accent: string;
  text: string;
  wash: [string, string];
  fill: [string, string];
  shadow: string;
}

/** The light in a filled tile's top right corner: white, this strong, over the middle of its gradient. */
export const WIDGET_GLOW = 0.08;

/** Muted text on a wash, which is darker than a card by day and lighter after dark: a step nearer the ink. */
export const mutedOnWash = (p: Palette) => mix(p.muted, p.ink, 0.1);

export const WIDGET_TONES: Record<Scheme, Record<WidgetHue, WidgetTones>> = {
  light: {
    violet: { accent: '#6E5BF0', text: '#6650E5', wash: ['#ECE8FF', '#FFFFFF'], fill: ['#7759FB', '#4F35DB'], shadow: '#5B45E0' },
    blue: { accent: '#3D7BF0', text: '#2663D6', wash: ['#E1ECFF', '#FFFFFF'], fill: ['#106EF4', '#1F4FCF'], shadow: '#2A5FD8' },
    teal: { accent: '#139690', text: '#007974', wash: ['#DBF4F1', '#FFFFFF'], fill: ['#028575', '#066A78'], shadow: '#0F7F86' },
    pink: { accent: '#D4428A', text: '#BF2C78', wash: ['#FFE4F0', '#FFFFFF'], fill: ['#DE1D80', '#B01E6E'], shadow: '#C2337C' },
    sky: { accent: '#1F93CF', text: '#0472A5', wash: ['#DDF2FC', '#FFFFFF'], fill: ['#067BC1', '#1258B0'], shadow: '#2B8BD8' },
    ink: { accent: '#16151E', text: '#16151E', wash: ['#E7E6EF', '#FFFFFF'], fill: ['#36334F', '#16151E'], shadow: '#16151E' },
  },
  dark: {
    violet: { accent: '#A194FF', text: '#A194FF', wash: ['#29224D', '#171922'], fill: ['#7759FB', '#4F35DB'], shadow: '#000000' },
    blue: { accent: '#78A8FF', text: '#78A8FF', wash: ['#1A2A4A', '#171922'], fill: ['#106EF4', '#1F4FCF'], shadow: '#000000' },
    teal: { accent: '#48CFC5', text: '#48CFC5', wash: ['#12363A', '#171922'], fill: ['#028575', '#066A78'], shadow: '#000000' },
    pink: { accent: '#FF85BE', text: '#FF85BE', wash: ['#3D1B30', '#171922'], fill: ['#DE1D80', '#B01E6E'], shadow: '#000000' },
    sky: { accent: '#74CDF7', text: '#74CDF7', wash: ['#123244', '#171922'], fill: ['#067BC1', '#1258B0'], shadow: '#000000' },
    ink: { accent: '#ECEDF3', text: '#ECEDF3', wash: ['#2A2C38', '#171922'], fill: ['#4A4D5E', '#262833'], shadow: '#000000' },
  },
};

/**
 * The whole palette of a card in one of the widgets' colours (decision-card-colours.md): its wash the ground, its fill
 * the main button, its tone for words and drawings, and everything else the scheme's own. After dark the ink fill is as
 * dark as the ground, so there the main button stays the light one.
 */
export function cardPalette(scheme: Scheme, hue: WidgetHue): Palette {
  const p = PALETTES[scheme];
  const t = WIDGET_TONES[scheme][hue];
  const own = scheme === 'light' ? t.fill[1] : t.fill[0];
  const button = scheme === 'dark' && hue === 'ink' ? { accent: p.accent, onAccent: p.onAccent } : { accent: own, onAccent: '#FFFFFF' };
  return {
    ...p,
    ...button,
    surface: t.wash[0],
    raised: scheme === 'light' ? p.raised : p.sunk,
    muted: mutedOnWash(p),
    waitingText: mix(p.waitingText, p.ink, 0.1),
    chatAccent: t.accent,
    chatAccentText: t.text,
    mark: t.accent,
  };
}

// Tailwind's colour names (bg-surface, text-on-accent …) read these CSS
// variables; the root view sets them for the current scheme (app/_layout.tsx).
export const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export const COLOR_NAMES = Object.keys(LIGHT).map(kebab);

/**
 * What a `text-` class reads when it isn't its own name's variable: a dot, a fill or an icon needs 3:1 against
 * what is behind it, words need 4.5:1, so `bg-waiting` and `text-waiting` are two tones of the same orange.
 * `__tests__/contrast.test.ts` holds every pair in use to its ratio.
 */
export const TEXT_COLORS = { ok: 'ok-text', no: 'no-text', waiting: 'waiting-text', 'chat-accent': 'chat-accent-text' } as const;

/** Headings: Rubik, loaded in app/_layout.tsx. Body text stays the phone's own face. */
export const FONTS = {
  display: 'Rubik_600SemiBold',
  displayMedium: 'Rubik_500Medium',
} as const;

/**
 * The ring's parts, in fixed order, on a card (empresa-sections.md, decision 2): told apart by people who
 * don't see some colours too, checked for each scheme. Every part is also named beside the ring.
 */
export const CHART: Record<Scheme, readonly string[]> = {
  light: ['#5B4FD6', '#1F9E8F', '#C98A12', '#C4477F', '#3D7BF0'],
  dark: ['#8F84FF', '#1F9E8F', '#C98A12', '#D45B92', '#3D7BF0'],
};

/**
 * `n` shades of one of the ring's colours, for what is inside that part: the first the strongest, each
 * next one nearer the card.
 */
export function shades(color: string, n: number, scheme: Scheme): string[] {
  const [strong, soft] = scheme === 'light' ? [mix(color, '#000000', 0.25), mix(color, '#FFFFFF', 0.6)] : [mix(color, '#FFFFFF', 0.4), mix(color, '#171922', 0.5)];
  return Array.from({ length: n }, (_, i) => (n === 1 ? color : mix(strong, soft, i / (n - 1))));
}

/** `a` with `part` (0 to 1) of `b` in it; both `#RRGGBB`. */
function mix(a: string, b: string, part: number): string {
  const at = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(at(a, i) + (at(b, i) - at(a, i)) * part).toString(16).padStart(2, '0')).join('')}`;
}
