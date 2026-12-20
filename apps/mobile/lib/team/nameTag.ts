import nameTagsJson from '@/assets/ghosts/parts/name-tags.json';

// The agent's name on the badge and the pocket (Álvaro, 2026-12-20): Rubik Bold in capitals, laid out exactly as
// Blender lays it out in the pictures he chose (design/blender/letters.py measured the letters and the two spots
// into name-tags.json). Shrunk to fit the width; a long name of two words goes on two tight lines, each keeping the
// spot's top and bottom room, and smaller still only if needed. Never wider or taller than the spot, never cut.

type Vec3 = [number, number, number];
/** A glyph's ink box at size 1: min x, max x, min y, max y from its pen and baseline; null for a space. */
type Ink = [number, number, number, number] | null;

export interface NameFont {
  /** From one baseline to the next at line spacing 1, at size 1. */
  lineStep: number;
  glyphs: Record<string, { advance: number; ink: Ink }>;
}

export interface NameSpot {
  /** Where the middle of the name goes and how the spot lies, in the model's own space (1 unit tall). */
  center: Vec3;
  right: Vec3;
  up: Vec3;
  normal: Vec3;
  size: number;
  /** How the pen moves after a letter: its advance times advanceScale, plus advanceExtra (the spot's spacing). */
  advanceScale: number;
  advanceExtra: number;
  maxWidth: number;
  maxHeight: number;
  /** The ink, linear RGB. */
  color: Vec3;
}

export interface NameFit {
  /** Shrinking a name with a space below this share of its size puts it on two lines instead. */
  wrapBelow: number;
  /** The two lines' spacing, as a share of the font's line step. */
  lineSpacing: number;
}

export const NAME_TAG_PARTS = ['badge', 'pocket'] as const;
export type NameTagPart = (typeof NAME_TAG_PARTS)[number];

export interface NameTags {
  font: NameFont;
  fit: NameFit;
  spots: Record<NameTagPart, NameSpot>;
}

export const NAME_TAGS = nameTagsJson as unknown as NameTags;

/** One letter placed: its glyph, and its pen on the baseline in the spot's plane (model units from the centre). */
export interface PlacedGlyph {
  char: string;
  x: number;
  y: number;
}

export interface NameLayout {
  /** The letters' size: each glyph is drawn scaled by it. */
  size: number;
  glyphs: PlacedGlyph[];
}

/** The name as it is written on the tag: capitals, one space between words, and only letters the font has (an
 * accent it lacks falls back to its bare letter; anything else is left out). */
export function nameTagText(name: string, font: NameFont = NAME_TAGS.font): string {
  const chars = Array.from(name.toUpperCase().replace(/\s+/g, ' ')).flatMap((c) => {
    if (font.glyphs[c]) return [c];
    return Array.from(c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).filter((b) => font.glyphs[b]);
  });
  return chars.join('').replace(/ +/g, ' ').trim();
}

interface Line {
  chars: string[];
  pens: number[];
  /** Ink box at size 1, from the first pen; null when the line has no ink. */
  ink: [number, number, number, number] | null;
}

function lineOf(text: string, spot: NameSpot, font: NameFont): Line {
  const chars = Array.from(text);
  const pens: number[] = [];
  let pen = 0;
  let ink: Line['ink'] = null;
  for (const c of chars) {
    const g = font.glyphs[c]!;
    pens.push(pen);
    if (g.ink) {
      const [x0, x1, y0, y1] = [pen + g.ink[0], pen + g.ink[1], g.ink[2], g.ink[3]];
      ink = ink ? [Math.min(ink[0], x0), Math.max(ink[1], x1), Math.min(ink[2], y0), Math.max(ink[3], y1)] : [x0, x1, y0, y1];
    }
    pen += g.advance * spot.advanceScale + spot.advanceExtra;
  }
  return { chars, pens, ink };
}

/** The lines, each centred on its own ink, as a block: its width and height at size 1, and the baseline of each. */
function block(lines: Line[], step: number) {
  const inked = lines.flatMap((l, i) => (l.ink ? [{ ink: l.ink, base: -i * step }] : []));
  const width = Math.max(...inked.map(({ ink }) => ink[1] - ink[0]));
  const top = Math.max(...inked.map(({ ink, base }) => base + ink[3]));
  const bottom = Math.min(...inked.map(({ ink, base }) => base + ink[2]));
  return { width, height: top - bottom, middle: (top + bottom) / 2 };
}

/**
 * Where each letter of `name` goes on a spot, or null when there is nothing to write. Follows Blender's fit in the
 * chosen pictures (namesD3.py): full size when the name fits the width; else shrunk to it; and when that shrink
 * would be below fit.wrapBelow and the name has a space, two lines split at the first space, as big as the wider
 * allows (never above full size). Either way, a block taller than the spot's maxHeight shrinks to it.
 */
export function layoutName(name: string | null | undefined, spot: NameSpot, font: NameFont = NAME_TAGS.font, fit: NameFit = NAME_TAGS.fit): NameLayout | null {
  const text = name ? nameTagText(name, font) : '';
  let lines = [lineOf(text, spot, font)];
  if (!lines[0]!.ink) return null;
  let step = 0;
  let { width, height, middle } = block(lines, step);
  let size = spot.size;
  if (width * size > spot.maxWidth) {
    let k = spot.maxWidth / (width * size);
    const space = text.indexOf(' ');
    if (k < fit.wrapBelow && space > 0) {
      lines = [lineOf(text.slice(0, space), spot, font), lineOf(text.slice(space + 1), spot, font)];
      step = font.lineStep * fit.lineSpacing;
      ({ width, height, middle } = block(lines, step));
      k = Math.min(1, spot.maxWidth / (width * size));
    }
    size *= k;
    if (height * size > spot.maxHeight) size *= spot.maxHeight / (height * size);
  }
  const glyphs: PlacedGlyph[] = [];
  lines.forEach((line, i) => {
    if (!line.ink) return;
    const shift = -(line.ink[0] + line.ink[1]) / 2;
    line.chars.forEach((char, j) => {
      if (font.glyphs[char]!.ink) glyphs.push({ char, x: (line.pens[j]! + shift) * size, y: (-i * step - middle) * size });
    });
  });
  return { size, glyphs };
}
