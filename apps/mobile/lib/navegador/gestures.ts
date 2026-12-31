// What a finger on the agent's tab sends to the runner (apps/runner/src/streamer.ts plays it): a tap goes whole, once it
// lifts, for the page's `<select>`s are answered on the phone; one that moves or stays goes as it happens, so the page
// scrolls under it, a slider follows it and «mantén pulsado» lasts what the person holds. The frame is drawn 1:1 with
// the tab's CSS viewport, so a point on it is a point of the page.

import { FINGER_REPEAT_MS } from '@ghostaff/shared';

export type FingerInput = { kind: 'tap' | 'down' | 'move'; x: number; y: number } | { kind: 'up' };

/** Moving this far from where it went down makes a touch a drag. */
const TAP_SLOP_PX = 8;
/** Held this long without moving, a touch is no tap. */
const HOLD_MS = 500;
/** At most this often is a move sent, the newest: Realtime's Free plan has 100 messages a second for everyone. */
const MOVE_INTERVAL_MS = 80;

export interface FingerTracker {
  down(x: number, y: number): void;
  move(x: number, y: number): void;
  up(): void;
  /** The system took the touch: what the page has down is lifted, and nothing is tapped. */
  cancel(): void;
}

/** One finger at a time, from going down to lifting; `send` gets what the runner is to play. */
export function fingerTracker(send: (input: FingerInput) => void): FingerTracker {
  let start = { x: 0, y: 0 };
  let at = start;
  /** The page has the finger down. */
  let sent = false;
  let unsentMove = false;
  let hold: ReturnType<typeof setTimeout> | undefined;
  let next: ReturnType<typeof setTimeout> | undefined;
  let repeat: ReturnType<typeof setInterval> | undefined;

  const stop = () => {
    clearTimeout(hold);
    clearTimeout(next);
    clearInterval(repeat);
    next = undefined;
    sent = false;
    unsentMove = false;
  };
  const sendMove = () => {
    unsentMove = false;
    send({ kind: 'move', ...at });
    next = setTimeout(() => {
      next = undefined;
      if (unsentMove) sendMove();
    }, MOVE_INTERVAL_MS);
  };
  const sendDown = () => {
    clearTimeout(hold);
    sent = true;
    send({ kind: 'down', ...start });
    repeat = setInterval(() => send({ kind: 'move', ...at }), FINGER_REPEAT_MS);
  };

  return {
    down(x, y) {
      stop();
      start = at = { x, y };
      hold = setTimeout(sendDown, HOLD_MS);
    },
    move(x, y) {
      at = { x, y };
      if (!sent) {
        if (Math.hypot(x - start.x, y - start.y) < TAP_SLOP_PX) return;
        sendDown();
      }
      if (next) unsentMove = true;
      else sendMove();
    },
    up() {
      if (!sent) send({ kind: 'tap', ...start });
      else {
        if (unsentMove) send({ kind: 'move', ...at });
        send({ kind: 'up' });
      }
      stop();
    },
    cancel() {
      if (sent) send({ kind: 'up' });
      stop();
    },
  };
}
