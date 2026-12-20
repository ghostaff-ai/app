import { layoutName, NAME_TAGS, type NameLayout, type NameSpot, nameTagText } from '@/lib/team/nameTag';

// The real metrics and spots design/blender/letters.py measured: what the app draws.
const { font, fit, spots } = NAME_TAGS;

/** The ink box of a layout, in model units round the spot's centre. */
function box(l: NameLayout) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const g of l.glyphs) {
    const ink = font.glyphs[g.char]!.ink!;
    xs.push(g.x + ink[0] * l.size, g.x + ink[1] * l.size);
    ys.push(g.y + ink[2] * l.size, g.y + ink[3] * l.size);
  }
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
}
const lines = (l: NameLayout) => new Set(l.glyphs.map((g) => g.y)).size;
const text = (l: NameLayout) => l.glyphs.map((g) => g.char).join('');

describe.each(Object.entries(spots) as [string, NameSpot][])('the name on the %s', (_, spot) => {
  it('writes a short name in capitals at full size, on one line, centred', () => {
    const l = layoutName('Lucía', spot)!;
    expect(text(l)).toBe('LUCÍA');
    expect(l.size).toBe(spot.size);
    expect(lines(l)).toBe(1);
    const b = box(l);
    expect(b.left + b.right).toBeCloseTo(0, 6);
    expect(b.top + b.bottom).toBeCloseTo(0, 6);
  });

  it('shrinks a long word to the width, on one line', () => {
    const l = layoutName('Bartolomé', spot)!;
    expect(l.size).toBeLessThan(spot.size);
    expect(lines(l)).toBe(1);
    const b = box(l);
    expect(b.right - b.left).toBeCloseTo(spot.maxWidth, 6);
    expect(b.top - b.bottom).toBeLessThanOrEqual(spot.maxHeight + 1e-9);
  });

  it('puts a long name of two words on two lines, within the width and the height', () => {
    const l = layoutName('María José', spot)!;
    expect(lines(l)).toBe(2);
    expect(text(l)).toBe('MARÍAJOSÉ');
    const b = box(l);
    expect(b.right - b.left).toBeLessThanOrEqual(spot.maxWidth + 1e-9);
    expect(b.top - b.bottom).toBeLessThanOrEqual(spot.maxHeight + 1e-9);
    // As big as the room allows: one of the two limits is reached.
    expect(Math.max((b.right - b.left) / spot.maxWidth, (b.top - b.bottom) / spot.maxHeight)).toBeCloseTo(1, 6);
    // The lines sit tight: a baseline apart of the fit's line spacing.
    const ys = [...new Set(l.glyphs.map((g) => g.y))];
    expect(Math.abs(ys[0]! - ys[1]!)).toBeCloseTo(font.lineStep * fit.lineSpacing * l.size, 9);
  });

  it('keeps a very long single word within both limits', () => {
    const l = layoutName('Maximiliano Bartolomeo Fernández', spot)!;
    const b = box(l);
    expect(b.right - b.left).toBeLessThanOrEqual(spot.maxWidth + 1e-9);
    expect(b.top - b.bottom).toBeLessThanOrEqual(spot.maxHeight + 1e-9);
  });

  it('draws nothing for no name', () => {
    expect(layoutName('', spot)).toBeNull();
    expect(layoutName('   ', spot)).toBeNull();
    expect(layoutName(null, spot)).toBeNull();
    expect(layoutName('🙂', spot)).toBeNull();
  });
});

describe('nameTagText', () => {
  it('keeps the Spanish letters, in capitals', () => {
    expect(nameTagText('ángel núñez')).toBe('ÁNGEL NÚÑEZ');
    expect(nameTagText('Güell')).toBe('GÜELL');
  });

  it('falls back to the bare letter for an accent the font lacks, and drops what it cannot write', () => {
    expect(nameTagText('Åsa')).toBe('ASA');
    expect(nameTagText('  Ana   🙂  María ')).toBe('ANA MARÍA');
  });
});
