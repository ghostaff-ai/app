import { gestureOf } from '@/lib/navegador/gestures';

// What a finger on the agent's tab means to the runner (apps/runner/src/streamer.ts): a tap, a long press, or a
// scroll. Samples are where the finger was, in the tab's CSS pixels, and when (ms).

it('a short touch that barely moves is a tap where it went down', () => {
  expect(gestureOf([{ x: 100, y: 200, t: 0 }, { x: 103, y: 202, t: 120 }])).toEqual({ kind: 'tap', x: 100, y: 200 });
});

it('a touch held 500 ms or more without moving is a long press', () => {
  expect(gestureOf([{ x: 100, y: 200, t: 0 }, { x: 102, y: 201, t: 300 }, { x: 101, y: 200, t: 650 }])).toEqual({ kind: 'press', x: 100, y: 200 });
  expect(gestureOf([{ x: 10, y: 10, t: 0 }, { x: 10, y: 10, t: 499 }]).kind).toBe('tap');
  expect(gestureOf([{ x: 10, y: 10, t: 0 }, { x: 10, y: 10, t: 500 }]).kind).toBe('press');
});

it('a drag of −300 px scrolls the page 300 px down, from where it started', () => {
  expect(gestureOf([{ x: 100, y: 500, t: 0 }, { x: 100, y: 350, t: 100 }, { x: 100, y: 200, t: 250 }])).toEqual({ kind: 'wheel', x: 100, y: 500, dx: 0, dy: 300 });
  expect(gestureOf([{ x: 300, y: 100, t: 0 }, { x: 180, y: 140, t: 900 }])).toEqual({ kind: 'wheel', x: 300, y: 100, dx: 120, dy: -40 });
});

it('moving 8 px or more is not a tap, even when the finger comes back', () => {
  expect(gestureOf([{ x: 0, y: 0, t: 0 }, { x: 0, y: 8, t: 50 }]).kind).toBe('wheel');
  expect(gestureOf([{ x: 0, y: 0, t: 0 }, { x: 20, y: 0, t: 50 }, { x: 1, y: 0, t: 100 }]).kind).toBe('wheel');
  expect(gestureOf([{ x: 0, y: 0, t: 0 }, { x: 5, y: 5, t: 50 }]).kind).toBe('tap');
});

it('one sample (a touch let go at once) is a tap', () => {
  expect(gestureOf([{ x: 7, y: 9, t: 0 }])).toEqual({ kind: 'tap', x: 7, y: 9 });
});
