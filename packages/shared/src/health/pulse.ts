// A band's 5-minute blocks: which pulses are real, and what they say of a day (docs/plans/ongoing/wearables.md).
//
// Lying still off the wrist, Jaime's Veepoo H7 keeps reporting a pulse, and says it is worn. Seen on 2026-12-21 and
// 2026-12-28: hours around 87 bpm without a step, each block independent of the one before (SD 2.6). A heart at rest
// drifts: a block looks like its neighbours. `phantomPulse` finds those stretches, and nothing counts their pulse.
// Known limit: a person sitting still at 80–95 bpm whose blocks don't drift reads the same, and loses that hour.

export interface PulseBlock {
  /** The band's local minute, HH:MM. */
  time: string;
  hr: number | null;
  steps: number | null;
}

/** Readings looked at together: an hour of 5-minute blocks. */
const WINDOW = 12;
const PHANTOM_MIN_BPM = 80;
const PHANTOM_MAX_BPM = 95;
const PHANTOM_MAX_SD = 4;
/** From here up, a block follows the one before it: a real pulse. */
const DRIFTS = 0.5;
/** Blocks further apart than this are not one stretch. */
const MAX_GAP_MINUTES = 15;

export const minuteOfDay = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const sd = (xs: readonly number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

/** How much each reading follows the one before it: 1 the same, 0 not at all. */
function drift(xs: readonly number[]): number {
  const m = mean(xs);
  const total = xs.reduce((sum, x) => sum + (x - m) ** 2, 0);
  if (total === 0) return 0;
  return xs.slice(1).reduce((sum, x, i) => sum + (x - m) * (xs[i]! - m), 0) / total;
}

const looksPhantom = (hrs: readonly number[]) => {
  const m = mean(hrs);
  return m >= PHANTOM_MIN_BPM && m <= PHANTOM_MAX_BPM && sd(hrs) <= PHANTOM_MAX_SD && drift(hrs) < DRIFTS;
};

/** The times of one day's blocks whose pulse the band made up lying still. Blocks in order of time. */
export function phantomPulse(blocks: readonly PulseBlock[]): Set<string> {
  const phantom = new Set<string>();
  let still: { time: string; hr: number }[] = [];
  const close = () => {
    for (let i = 0; i + WINDOW <= still.length; i++) {
      const w = still.slice(i, i + WINDOW);
      if (looksPhantom(w.map((b) => b.hr))) for (const b of w) phantom.add(b.time);
    }
    still = [];
  };
  for (const b of blocks) {
    if (b.steps) {
      close();
      continue;
    }
    if (!b.hr) continue;
    const last = still.at(-1);
    if (last && minuteOfDay(b.time) - minuteOfDay(last.time) > MAX_GAP_MINUTES) close();
    still.push({ time: b.time, hr: b.hr });
  }
  close();
  return phantom;
}

/** The same blocks, with no pulse where the band made it up. */
export function realPulse<T extends PulseBlock>(blocks: readonly T[]): T[] {
  const phantom = phantomPulse(blocks);
  return blocks.map((b) => (phantom.has(b.time) ? { ...b, hr: null } : b));
}
