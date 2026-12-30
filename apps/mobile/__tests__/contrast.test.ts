import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import resolveConfig from 'tailwindcss/resolveConfig';
import { FILE_COLOURS } from '../components/chat/fileColours';
import { cardPalette, kebab, mutedOnWash, type Palette, PALETTES, type Scheme, TEXT_COLORS, WIDGET_GLOW, WIDGET_TONES, type WidgetHue } from '../lib/palette';
import { PERSON_COLOURS } from '../lib/chat';
import tailwind from '../tailwind.config';
import { COLOURS } from '../lib/wallpapers';
import { contrast, over, type Rgb, rgb } from '../test/contrast';

// Every pair of colours the app draws, held to WCAG AA: 4.5:1 for words (none of ours count as large but the
// titles, which are ink), 3:1 for icons, dots and fills. A new pair of text and ground goes in this list.

type Name = keyof Palette;
type Ground = Name | { tint: Name; on: Name };

/** Words and what they are written on. */
const WORDS: Array<[text: Name, on: Ground[], where: string]> = [
  ['ink', ['surface', 'card', 'sunk', 'raised', 'mine', 'mineSunk', 'theirs', 'chip'], 'everything'],
  ['ink', [{ tint: 'muted', on: 'card' }], 'the «En la línea» pill'],
  ['muted', ['surface', 'card', 'sunk', 'theirs', 'chip'], 'subtitles, captions, placeholders, a message’s time'],
  ['onAccent', ['accent'], 'the main button'],
  ['noText', ['surface', 'card', 'sunk', 'theirs', 'mine'], 'errors, «Revisar», an unsent voice note'],
  ['okText', ['surface', 'card', 'sunk', { tint: 'ok', on: 'card' }], 'a goal ahead, a figure going up'],
  ['waitingText', ['surface', 'card', 'sunk', { tint: 'waiting', on: 'card' }], '«Te espera», a goal behind'],
  ['onWaiting', ['waiting'], 'the count that waits for you'],
  ['late', ['surface', 'card'], 'a date that has passed'],
  ['mineMuted', ['mine', 'mineSunk'], 'your message’s time, a file or link in it'],
  ['chatAccentText', ['surface', 'card', 'sunk', 'theirs', 'mine'], 'the chat’s own buttons, a filter that is on'],
  ['onChatAccent', ['chatAccent'], 'the send button, the missed count'],
];

/** Icons, dots and fills, and what they sit on. */
const MARKS: Array<[mark: Name, on: Name[], where: string]> = [
  ['waiting', ['surface', 'card', 'sunk'], 'dots, borders, a goal’s bar'],
  ['ok', ['surface', 'card', 'sunk'], 'a step done, a goal’s bar'],
  ['no', ['surface', 'card', 'sunk', 'theirs'], 'a failing connection, the recording dot'],
  ['noText', ['mine'], 'a message that hasn’t gone'],
  ['mineMuted', ['mine'], 'ticks'],
  ['read', ['mine'], 'read ticks'],
  ['chatAccent', ['surface', 'card', 'sunk', 'theirs', 'mine'], 'the send button, the audio’s bars'],
  ['mark', ['card', 'sunk'], 'the bar or the line a drawing points at'],
];

/** The same on a decision's card, drawn in the colour of what it asks (cardPalette): its ground is the wash. */
const CARD_WORDS: Array<[text: Name, on: Name[], where: string]> = [
  ['ink', ['surface', 'card', 'raised', 'sunk'], 'the question, the context, an answer'],
  ['muted', ['surface', 'card', 'raised', 'sunk'], 'who asks, what an answer does, «Mañana a las 8:00»'],
  ['onAccent', ['accent'], 'the pick, the card’s look at the top'],
  ['chatAccentText', ['card'], '«Saber más»'],
  ['waitingText', ['surface'], 'a deadline that is today'],
  ['noText', ['surface'], 'an answer that failed'],
  ['okText', ['card'], 'a figure going up'],
  ['surface', ['ink'], '«Deshacer»'],
];

/** The chip is a little see-through, over the chat's wallpaper (below, over any); the rest are opaque. */
function ground(p: Palette, on: Ground): Rgb {
  if (typeof on === 'object') return over(rgb(p[on.tint]), 0.15, rgb(p[on.on]));
  return rgb(p[on], on === 'chip' ? rgb(p.surface) : undefined);
}

const nameOf = (on: Ground) => (typeof on === 'object' ? `a tint of ${on.tint} on ${on.on}` : on);

describe.each(Object.keys(PALETTES) as Scheme[])('contrast in %s', (scheme) => {
  const p = PALETTES[scheme];

  it.each(WORDS.flatMap(([text, on, where]) => on.map((g) => [text, nameOf(g), where, g] as const)))('reads %s on %s (%s)', (text, _name, _where, g) => {
    expect(contrast(rgb(p[text]), ground(p, g))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(MARKS.flatMap(([mark, on, where]) => on.map((g) => [mark, g, where] as const)))('shows %s on %s (%s)', (mark, on) => {
    expect(contrast(rgb(p[mark]), ground(p, on))).toBeGreaterThanOrEqual(3);
  });

  describe.each(Object.entries(WIDGET_TONES[scheme]))('a widget in %s', (_hue, tones) => {
    const white = rgb('#FFFFFF');
    const [from, to] = tones.fill.map((f) => rgb(f)) as [Rgb, Rgb];

    it('reads its name, its captions and its own colour on a card and on its wash', () => {
      for (const g of [rgb(p.card), ...tones.wash.map((w) => rgb(w))]) {
        expect(contrast(rgb(mutedOnWash(p)), g)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(rgb(tones.text), g)).toBeGreaterThanOrEqual(4.5);
        // A done item: ink at 0.7 (WidgetBody).
        expect(contrast(over(rgb(p.ink), 0.7, g), g)).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('reads white on its fill, from corner to corner and under the glow', () => {
      for (const g of [from, to, over(white, WIDGET_GLOW, over(from, 0.5, to))]) expect(contrast(white, g)).toBeGreaterThanOrEqual(4.5);
    });

    it('shows its icon on its accent', () => {
      expect(contrast(rgb(scheme === 'dark' ? p.surface : '#FFFFFF'), rgb(tones.accent))).toBeGreaterThanOrEqual(3);
    });
  });

  describe.each(Object.keys(WIDGET_TONES[scheme]) as WidgetHue[])('a decision’s card in %s', (hue) => {
    const card = cardPalette(scheme, hue);
    it.each(CARD_WORDS.flatMap(([text, on, where]) => on.map((g) => [text, g, where] as const)))('reads %s on %s (%s)', (text, on) => {
      expect(contrast(rgb(card[text]), rgb(card[on]))).toBeGreaterThanOrEqual(4.5);
    });

    it('shows what its drawings point at, and the arrow that sends', () => {
      expect(contrast(rgb(card.mark), rgb(card.card))).toBeGreaterThanOrEqual(3);
      expect(contrast(rgb(card.onChatAccent), rgb(card.chatAccent))).toBeGreaterThanOrEqual(3);
    });
  });

  // Words on a wallpaper go on the chip. A photo is anything from black to white, and dimming only darkens it.
  const behind = [
    ['a black photo', '#000000'],
    ['a white photo', '#FFFFFF'],
    ...COLOURS.flatMap((colour) => {
      const { ground: g, stroke, gradient } = colour[scheme];
      return [g, stroke, ...gradient].map((v) => [`${colour.id} ${v}`, v] as const);
    }),
  ] as const;
  it.each(behind)('reads every word a wallpaper may carry over %s', (_name, wallpaper) => {
    const pill = rgb(p.chip, rgb(wallpaper));
    const words = [p.ink, p.muted, p.mineMuted, p.noText, ...PERSON_COLOURS.map((c) => c[scheme])];
    for (const w of words) expect(contrast(rgb(w), pill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(p.read), pill)).toBeGreaterThanOrEqual(3);
  });

  it('reads white on the button that removes', () => {
    expect(contrast(rgb('#FFFFFF'), rgb(p.no))).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each(PERSON_COLOURS.map((c) => [c.fill, c] as const))('a person in %s', (_fill, person) => {
  it('reads their initials on it', () => {
    expect(contrast(rgb('#FFFFFF'), rgb(person.fill))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.keys(PALETTES) as Scheme[])('reads their name on a bubble, a quote and a bar in %s', (scheme) => {
    for (const on of ['theirs', 'card', 'sunk', 'mineSunk'] as const) expect(contrast(rgb(person[scheme]), rgb(PALETTES[scheme][on]))).toBeGreaterThanOrEqual(4.5);
  });
});

it.each(Object.entries(FILE_COLOURS))('reads a file’s kind on its colour (%s)', (_kind, colour) => {
  expect(contrast(rgb('#FFFFFF'), rgb(colour))).toBeGreaterThanOrEqual(4.5);
});

describe('the classes', () => {
  const theme = resolveConfig(tailwind).theme as unknown as { textColor: Record<string, unknown>; backgroundColor: Record<string, unknown> };

  it.each(Object.entries(TEXT_COLORS))('writes text-%s in its tone for words, and fills in its own', (name, tone) => {
    expect(theme.textColor[name]).toBe(`var(--c-${tone})`);
    expect(theme.backgroundColor[name]).toBe(`var(--c-${name})`);
    expect(Object.keys(PALETTES.light).map(kebab)).toContain(tone);
  });

  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const path = join(dir, f);
      return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : [];
    });
  const root = join(__dirname, '..');
  const lines = ['app', 'components'].flatMap((d) => files(join(root, d))).flatMap((f) => readFileSync(f, 'utf8').split('\n').map((l) => [f.slice(root.length + 1), l] as const));

  it('never fades muted text: it is already as faint as it may be', () => {
    expect(lines.filter(([, l]) => /text-(mine-)?muted opacity-/.test(l))).toEqual([]);
  });

  it('never writes words in a colour meant for dots and fills', () => {
    expect(lines.filter(([, l]) => /<Text\b(?!.*aria-hidden).*\bcolor: [^}]*\bc\.(ok|no|waiting|chatAccent)\b/.test(l))).toEqual([]);
  });
});
