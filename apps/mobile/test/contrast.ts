// WCAG 2's contrast ratio between two opaque colours, for the palette's tests.

export type Rgb = readonly [number, number, number];

/** `#RRGGBB`, or `rgba(r,g,b,a)` laid over `behind`. */
export function rgb(color: string, behind?: Rgb): Rgb {
  const hex = /^#([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})$/.exec(color);
  if (hex) return [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16), parseInt(hex[3]!, 16)];
  const parts = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(color);
  if (!parts || !behind) throw new Error(`Not a colour this can read: ${color}`);
  return over([Number(parts[1]), Number(parts[2]), Number(parts[3])], Number(parts[4]), behind);
}

/** `top` at `alpha` over `behind`. */
export function over(top: Rgb, alpha: number, behind: Rgb): Rgb {
  const at = (i: 0 | 1 | 2) => top[i] * alpha + behind[i] * (1 - alpha);
  return [at(0), at(1), at(2)];
}

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
