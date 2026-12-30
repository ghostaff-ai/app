// Streams the agent's tab to the person's phone and plays the phone's touches and keys back into it, over CDP.
// The tab is sized to the phone's screen, so a point the phone sends is a CSS pixel of the tab. Chromium's screencast
// says when the tab repainted, but its own frames have one pixel per CSS pixel whatever the tab's scale, blurred on a
// phone: what goes out is a screenshot of the tab, taken then, at the scale emulated. At most one goes out per FRAME_INTERVAL_MS (the newest), and
// never more than MAX_UNSEEN of them wait for the phone's `seen`: a slow phone skips frames, nothing queues. A frame
// unseen for UNSEEN_FOR_MS stops counting: the broadcast delivers at most once, and a lost `seen` must not freeze it.
// Nothing of a frame or a keystroke is logged or kept beyond the newest frame, held to re-send on a rejoin.

import { MAX_TEXT_INPUT, MAX_UNSEEN, type HelloMessage, type InputMessage, type SeenMessage } from '@ghostaff/shared';
import type { Cdp } from './cdp';
import { log } from './log';
import type { RelayLink } from './relay';

/** At most 5 frames a second. */
const FRAME_INTERVAL_MS = 200;
/** How long a long press holds the touch. */
const PRESS_MS = 600;
const JPEG_QUALITY = 60;
/** The quality a screenshot over MAX_FRAME_CHARS is taken again with. */
const JPEG_QUALITY_WHEN_BIG = 35;
/** The largest frame sent, in base64 characters: Realtime refuses a broadcast over 256 KB on Supabase's Free plan. */
export const MAX_FRAME_CHARS = 240_000;
/** The most pixels a frame has per CSS pixel of the phone (plan's call: a 3× phone gets 2×). */
const MAX_FRAME_SCALE = 2;
/** How long a screenshot may take before the screencast's own frame goes instead: a page that hangs never answers it. */
const SCREENSHOT_WAIT_MS = 1_000;
const MAX_TOUCH_POINTS = 5;
/** How long a frame counts as waiting for the phone's `seen`. */
const UNSEEN_FOR_MS = 3_000;
/** The largest phone screen a hello may name, in CSS pixels, and its largest pixel ratio: anything past is not a phone. */
const MAX_SCREEN = 2_000;
const MAX_DPR = 4;
/**
 * How long `stop` waits for the input in play, and for each of its own calls. A call that waits on the page's main
 * thread (a touch, the focus check) never settles while the page hangs; `stop` ends every hand-off, so it is bounded.
 */
const STOP_WAIT_MS = 2_000;

const KEYS: Record<Extract<InputMessage, { kind: 'key' }>['key'], { code: number; text?: string }> = {
  Enter: { code: 13, text: '\r' },
  Backspace: { code: 8 },
  Tab: { code: 9 },
};

/**
 * What the focused element is, without reading what it holds: into open shadow roots and same-origin frames; a
 * cross-origin frame (a CAPTCHA) stays the frame itself, not editable, and the phone has a keyboard button for it.
 */
const FOCUS_EXPRESSION = `(() => {
  let el = document.activeElement;
  for (let depth = 0; el && depth < 32; depth++) {
    if (el.shadowRoot && el.shadowRoot.activeElement) { el = el.shadowRoot.activeElement; continue; }
    let inner = null;
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') { try { inner = el.contentDocument && el.contentDocument.activeElement; } catch (e) {} }
    if (inner) { el = inner; continue; }
    break;
  }
  if (!el) return { editable: false, password: false };
  if (el.tagName === 'TEXTAREA') return { editable: !el.disabled && !el.readOnly, password: false };
  if (el.tagName === 'INPUT') {
    const type = String(el.type || 'text').toLowerCase();
    const notText = ['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'];
    return { editable: !notText.includes(type) && !el.disabled && !el.readOnly, password: type === 'password' };
  }
  return { editable: el.isContentEditable === true, password: false };
})()`;

/**
 * Empties every password field that still holds something, in the page, its open shadow roots and same-origin frames,
 * before the tab goes back to the agent: what the person typed there is not the agent's to read. Nothing is read out:
 * it returns nothing. Other fields the person filled stay as they are.
 */
const CLEAR_PASSWORDS_EXPRESSION = `(() => {
  const clear = (root, depth) => {
    if (!root || depth > 8) return;
    for (const el of root.querySelectorAll('input')) {
      if (String(el.type || '').toLowerCase() !== 'password' || el.value === '') continue;
      el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) clear(el.shadowRoot, depth + 1);
      if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') { try { clear(el.contentDocument, depth + 1); } catch (e) {} }
    }
  };
  clear(document, 0);
})()`;

export interface Streamer {
  /** The streamed tab's URL and title now. */
  page(): Promise<{ url: string; title: string }>;
  /** When the last input the phone sent was played (by `now`), or null if none was. */
  lastInputAt(): number | null;
  /** Empties the page's password fields, ends the screencast, undoes the tab's phone emulation and detaches; stops hearing the phone. */
  stop(): Promise<void>;
}

export interface StreamerOptions {
  now?: () => number;
  /** A CDP call that failed while playing the phone's input. Gets the method's name and Chromium's error, never the input. */
  onError?: (what: string, error: unknown) => void;
}

/** The newest repaint, as the screencast sent it: one pixel per CSS pixel. */
interface Frame {
  jpeg: string;
  width: number;
  height: number;
}

/** Attaches to the newest open tab and streams it once the phone says `hello`. */
export async function startStreamer(cdp: Cdp, link: RelayLink, opts: StreamerOptions = {}): Promise<Streamer> {
  const now = opts.now ?? Date.now;
  const onError = opts.onError ?? ((what, error) => log.error('runner.handoff.stream.failed', { what, error }));

  const [target] = await cdp.pages();
  if (!target) throw new Error('no open tab to stream');
  const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: target.id, flatten: true });
  const call = <T = unknown>(method: string, params: object = {}) => cdp.send<T>(method, params, sessionId);

  let stopped = false;
  /** The phone's screen the tab is emulating, once that succeeded: until then no input is played. */
  let viewport: { width: number; height: number; dpr: number } | null = null;
  let lastInput: number | null = null;

  // Frames. `epoch` grows on every hello: sends of an earlier connection no longer count against the phone.
  let latest: Frame | null = null;
  let pending = false;
  let capturing = false;
  let lastSentAt = -Infinity;
  let seq = 0;
  let epoch = 0;
  let inFlight = 0;
  let unseen: { seq: number; sentAt: number }[] = [];
  let lastSeen = 0;
  let tick: ReturnType<typeof setTimeout> | null = null;
  let tickDue = 0;

  /** Flushes again in `wait` ms, or sooner if a flush is already due sooner. */
  const flushIn = (wait: number) => {
    const due = now() + wait;
    if (tick && tickDue <= due) return;
    if (tick) clearTimeout(tick);
    tickDue = due;
    tick = setTimeout(() => {
      tick = null;
      flush();
    }, wait);
  };

  /** The tab now, sharp; `frame`'s own image when a screenshot is too big for the relay or does not come. */
  const sharp = async (frame: Frame): Promise<Frame> => {
    try {
      for (const quality of [JPEG_QUALITY, JPEG_QUALITY_WHEN_BIG]) {
        const taken = call<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true });
        const { data } = await withinTime(taken, SCREENSHOT_WAIT_MS, 'Page.captureScreenshot');
        if (data.length <= MAX_FRAME_CHARS) return { ...frame, jpeg: data };
      }
    } catch (e) {
      if (!stopped) onError('Page.captureScreenshot', e);
    }
    return frame;
  };

  const flush = () => {
    if (stopped || capturing || !pending || !latest) return;
    const at = now();
    unseen = unseen.filter((u) => at - u.sentAt < UNSEEN_FOR_MS);
    if (inFlight + unseen.length >= MAX_UNSEEN) {
      if (unseen.length) flushIn(Math.min(...unseen.map((u) => u.sentAt)) + UNSEEN_FOR_MS - at);
      return;
    }
    const wait = lastSentAt + FRAME_INTERVAL_MS - at;
    if (wait > 0) return flushIn(wait);
    pending = false;
    lastSentAt = at;
    capturing = true;
    void sharp(latest).then((frame) => {
      capturing = false;
      if (stopped) return;
      send(frame);
      // The page may have repainted meanwhile.
      flush();
    });
  };

  const send = (frame: Frame) => {
    const at = now();
    const sentIn = epoch;
    const sentSeq = ++seq;
    inFlight++;
    link.send('frame', { seq: sentSeq, ...frame }).then(
      () => {
        if (sentIn !== epoch) return;
        inFlight--;
        if (sentSeq > lastSeen) unseen.push({ seq: sentSeq, sentAt: at });
      },
      () => {
        // Not delivered: not unseen either. The tab as it is then goes on the next tick.
        if (sentIn !== epoch) return;
        inFlight--;
        pending = true;
        flush();
      },
    );
  };

  const offFrame = cdp.on('Page.screencastFrame', (params: { data: string; sessionId: number; metadata: { deviceWidth: number; deviceHeight: number } }, from) => {
    if (stopped || from !== sessionId) return;
    call('Page.screencastFrameAck', { sessionId: params.sessionId }).catch((e) => onError('Page.screencastFrameAck', e));
    latest = { jpeg: params.data, width: params.metadata.deviceWidth, height: params.metadata.deviceHeight };
    pending = true;
    flush();
  });

  // The phone's screen. Calls to Chromium run one after another, in the order the phone sent them.
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (what: string, work: () => Promise<void>) => {
    queue = queue.then(work).catch((e) => onError(what, e));
  };

  link.on('hello', (hello) => {
    if (stopped || !isHello(hello)) return;
    epoch++;
    inFlight = 0;
    unseen = [];
    if (latest) {
      pending = true;
      lastSentAt = -Infinity;
      flush();
    }
    const same = viewport && viewport.width === hello.width && viewport.height === hello.height && viewport.dpr === hello.dpr;
    if (same) return;
    // Noted only once Chromium took it all: an emulation that failed is tried again on the next hello.
    enqueue('emulating the phone', async () => {
      await call('Emulation.setDeviceMetricsOverride', { width: hello.width, height: hello.height, deviceScaleFactor: Math.min(hello.dpr, MAX_FRAME_SCALE), mobile: true });
      await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: MAX_TOUCH_POINTS });
      await call('Page.startScreencast', {
        format: 'jpeg',
        quality: JPEG_QUALITY,
        maxWidth: hello.width,
        maxHeight: hello.height,
      });
      viewport = { width: hello.width, height: hello.height, dpr: hello.dpr };
    });
  });

  link.on('seen', (seen) => {
    if (stopped || !isSeen(seen)) return;
    lastSeen = Math.max(lastSeen, seen.seq);
    unseen = unseen.filter((u) => u.seq > seen.seq);
    flush();
  });

  // A long press held now, and the way to lift it early (stop).
  let liftPress: (() => void) | null = null;

  const sendFocus = async () => {
    const { result } = await call<{ result: { value?: unknown } }>('Runtime.evaluate', { expression: FOCUS_EXPRESSION, returnByValue: true });
    const value = result.value as { editable?: unknown; password?: unknown } | undefined;
    await link.send('focus', { editable: value?.editable === true, password: value?.password === true });
  };

  const touch = (type: 'touchStart' | 'touchEnd', point?: { x: number; y: number }) =>
    call('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: point.x, y: point.y }] : [] });

  const play = async (input: InputMessage) => {
    if (stopped) return;
    switch (input.kind) {
      case 'tap':
        await touch('touchStart', input);
        await touch('touchEnd');
        await sendFocus();
        return;
      case 'press':
        await touch('touchStart', input);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, PRESS_MS);
          liftPress = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        liftPress = null;
        await touch('touchEnd');
        return;
      case 'wheel':
        await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: input.x, y: input.y, deltaX: input.dx, deltaY: input.dy });
        return;
      case 'text':
        await call('Input.insertText', { text: input.text });
        return;
      case 'key': {
        const { code, text } = KEYS[input.key];
        const key = { key: input.key, code: input.key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
        await call('Input.dispatchKeyEvent', { type: 'keyDown', ...key, ...(text ? { text } : {}) });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
        // Tab and Enter move the focus: the phone learns whether it now sits on a password field.
        await sendFocus();
        return;
      }
    }
  };

  link.on('input', (input) => {
    if (stopped || !viewport || !isPlayable(input, viewport)) return;
    lastInput = now();
    enqueue(`playing a ${input.kind}`, () => play(input));
  });

  let stopping: Promise<void> | null = null;

  return {
    async page() {
      const { targetInfo } = await cdp.send<{ targetInfo: { url: string; title: string } }>('Target.getTargetInfo', { targetId: target.id });
      return { url: targetInfo.url, title: targetInfo.title };
    },
    lastInputAt: () => lastInput,
    stop() {
      stopping ??= (async () => {
        stopped = true;
        offFrame();
        if (tick) clearTimeout(tick);
        liftPress?.();
        await withinTime(queue, STOP_WAIT_MS).catch(() => {});
        const failures: unknown[] = [];
        for (const [method, params, session] of [
          ['Runtime.evaluate', { expression: CLEAR_PASSWORDS_EXPRESSION }, sessionId],
          ['Page.stopScreencast', {}, sessionId],
          ['Emulation.clearDeviceMetricsOverride', {}, sessionId],
          ['Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId],
          ['Target.detachFromTarget', { sessionId }, undefined],
        ] as const) {
          await withinTime(cdp.send(method, params, session), STOP_WAIT_MS, method).catch((e: unknown) => failures.push(e));
        }
        if (failures.length) throw failures[0];
      })();
      return stopping;
    },
  };
}

/** `work`, or a rejection naming `what` once `ms` have passed without it settling. */
function withinTime<T>(work: Promise<T>, ms: number, what = 'the input in play'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer within ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

function isHello(v: unknown): v is HelloMessage {
  const h = v as HelloMessage | null;
  return (
    !!h &&
    [h.width, h.height, h.dpr].every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0) &&
    h.width <= MAX_SCREEN &&
    h.height <= MAX_SCREEN &&
    h.dpr <= MAX_DPR
  );
}

function isSeen(v: unknown): v is SeenMessage {
  const s = v as SeenMessage | null;
  return !!s && typeof s.seq === 'number' && Number.isFinite(s.seq);
}

function isPlayable(v: unknown, viewport: { width: number; height: number }): v is InputMessage {
  const input = v as Record<string, unknown> | null;
  if (!input) return false;
  const inside = () =>
    isNumber(input.x) && isNumber(input.y) && input.x >= 0 && input.y >= 0 && input.x < viewport.width && input.y < viewport.height;
  switch (input.kind) {
    case 'tap':
    case 'press':
      return inside();
    case 'wheel':
      return inside() && isNumber(input.dx) && isNumber(input.dy);
    case 'text':
      return typeof input.text === 'string' && input.text.length > 0 && input.text.length <= MAX_TEXT_INPUT;
    case 'key':
      return typeof input.key === 'string' && Object.hasOwn(KEYS, input.key);
    default:
      return false;
  }
}

function isNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}
