// What a finger on the agent's tab means to the runner (apps/runner/src/streamer.ts plays it): a tap, a long press
// or a scroll. The frame is drawn 1:1 with the tab's CSS viewport, so a point on it is a point of the page.

/** Where the finger was, in the page's CSS pixels, and when, in ms. */
export interface TouchSample {
  x: number;
  y: number;
  t: number;
}

export interface Gesture {
  kind: 'tap' | 'press' | 'wheel';
  x: number;
  y: number;
  dx?: number;
  dy?: number;
}

/** Moving this far from where it went down makes a touch a scroll. */
const TAP_SLOP_PX = 8;
/** Held this long without moving, a touch is a long press (the runner holds it 600 ms). */
const PRESS_MS = 500;

/**
 * A whole touch, from the finger going down to it lifting: a tap if it moved under 8 px and was held under 500 ms,
 * a long press if it moved under 8 px and was held longer, otherwise a scroll by the drag turned round (dragging the
 * page up 300 px scrolls it 300 px down), at the point it started.
 */
export function gestureOf(samples: TouchSample[]): Gesture {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) throw new Error('a gesture needs at least one sample');
  const moved = Math.max(...samples.map((s) => Math.hypot(s.x - first.x, s.y - first.y)));
  if (moved < TAP_SLOP_PX) return { kind: last.t - first.t >= PRESS_MS ? 'press' : 'tap', x: first.x, y: first.y };
  return { kind: 'wheel', x: first.x, y: first.y, dx: first.x - last.x, dy: first.y - last.y };
}
