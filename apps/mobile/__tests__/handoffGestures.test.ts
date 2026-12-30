import { type FingerInput, fingerTracker } from '@/lib/navegador/gestures';

// What a finger on the agent's tab sends to the runner (apps/runner/src/streamer.ts): a tap whole, a drag or a hold as
// it happens. Points are in the tab's CSS pixels.

let sent: FingerInput[];
let finger: ReturnType<typeof fingerTracker>;
const wait = (ms: number) => jest.advanceTimersByTime(ms);

beforeEach(() => {
  jest.useFakeTimers();
  sent = [];
  finger = fingerTracker((input) => sent.push(input));
});
afterEach(() => jest.useRealTimers());

it('a short touch that barely moves is a tap where it went down, sent once it lifts', () => {
  finger.down(100, 200);
  finger.move(103, 202);
  wait(499);
  expect(sent).toEqual([]);
  finger.up();
  wait(5_000);
  expect(sent).toEqual([{ kind: 'tap', x: 100, y: 200 }]);
});

it('a drag goes as it happens, from where the finger went down, and ends where it lifted', () => {
  finger.down(100, 500);
  finger.move(100, 480);
  expect(sent).toEqual([{ kind: 'down', x: 100, y: 500 }, { kind: 'move', x: 100, y: 480 }]);
  // Between two sends only the newest place counts.
  finger.move(100, 450);
  finger.move(100, 420);
  wait(80);
  expect(sent.slice(2)).toEqual([{ kind: 'move', x: 100, y: 420 }]);
  finger.move(100, 400);
  finger.up();
  wait(5_000);
  expect(sent.slice(3)).toEqual([{ kind: 'move', x: 100, y: 400 }, { kind: 'up' }]);
});

it('moving 8 px or more is not a tap, even when the finger comes back', () => {
  finger.down(0, 0);
  finger.move(0, 8);
  finger.move(0, 0);
  finger.up();
  expect(sent.map((i) => i.kind)).toEqual(['down', 'move', 'move', 'up']);
});

it('a finger held 500 ms is down on the page until it lifts, repeated every second so the runner keeps it', () => {
  finger.down(10, 20);
  wait(500);
  expect(sent).toEqual([{ kind: 'down', x: 10, y: 20 }]);
  wait(2_000);
  expect(sent.slice(1)).toEqual([{ kind: 'move', x: 10, y: 20 }, { kind: 'move', x: 10, y: 20 }]);
  finger.up();
  wait(5_000);
  expect(sent.slice(3)).toEqual([{ kind: 'up' }]);
});

it('a touch the system takes lifts what the page has down, and taps nothing', () => {
  finger.down(10, 20);
  finger.cancel();
  wait(5_000);
  expect(sent).toEqual([]);
  finger.down(10, 20);
  finger.move(10, 90);
  finger.cancel();
  wait(5_000);
  expect(sent.map((i) => i.kind)).toEqual(['down', 'move', 'up']);
});
