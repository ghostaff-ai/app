// The parts of a whole, for Empresa's ring (components/connections/AiSpend.tsx).

export interface Share {
  key: string;
  name: string;
  value: number;
  /** A line of its own under the name. */
  detail?: string;
}

/** As many parts as the ring tells apart by colour. */
export const MAX_SHARES = 5;

/** The biggest parts, and the rest as one «Otros». Expects the most first. */
export function foldShares(shares: readonly Share[], max = MAX_SHARES): Share[] {
  if (shares.length <= max) return [...shares];
  const rest = shares.slice(max - 1);
  return [...shares.slice(0, max - 1), { key: 'rest', name: 'Otros', value: rest.reduce((s, x) => s + x.value, 0) }];
}

/** Whole percentages that add up to 100: the largest remainders get the spare points. All zero when there is nothing. */
export function wholePercents(values: readonly number[]): number[] {
  const total = values.reduce((s, v) => s + v, 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const out = exact.map(Math.floor);
  const byRemainder = exact.map((e, i) => ({ i, left: e - out[i]! })).sort((a, b) => b.left - a.left);
  const spare = 100 - out.reduce((s, v) => s + v, 0);
  for (const { i } of byRemainder.slice(0, spare)) out[i]! += 1;
  return out;
}

/** «34 %», and «<1 %» for a part too small to count but not nothing. */
export const shareLabel = (percent: number, value: number) => (percent === 0 && value > 0 ? '<1 %' : `${percent} %`);
