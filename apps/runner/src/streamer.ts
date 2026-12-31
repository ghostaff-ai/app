// Streams the agent's tab to the person's phone and plays the phone's touches and keys back into it, over CDP.
// The tab is sized to the phone's screen, so a point the phone sends is a CSS pixel of the tab. Chromium's screencast
// says when the tab repainted, but its own frames have one pixel per CSS pixel whatever the tab's scale, blurred on a
// phone: what goes out is a screenshot of the tab, taken then, at the scale emulated. At most one goes out per FRAME_INTERVAL_MS (the newest), and
// never more than MAX_UNSEEN of them wait for the phone's `seen`: a slow phone skips frames, nothing queues. A frame
// unseen for UNSEEN_FOR_MS stops counting: the broadcast delivers at most once, and a lost `seen` must not freeze it.
// The phone sees one window at a time: a new one the page opens as soon as it opens, and the one before when it closes.
// Nothing of a frame or a keystroke is logged or kept beyond the newest frame, held to re-send on a rejoin.

import { FINGER_REPEAT_MS, MAX_LINK, MAX_TEXT_INPUT, MAX_UNSEEN, type HelloMessage, type InputMessage, type SeenMessage } from '@ghostaff/shared';
import type { Cdp } from './cdp';
import { log } from './log';
import { CHOOSE_FUNCTION, controlAtExpression, DATE_VALUE, DESCRIBE_FUNCTION, type Described, FILL_FUNCTION } from './pageControl';
import { linkToOpen } from './pastedLink';
import type { RelayLink } from './relay';
import { followTabs, type Tab, TabClosed } from './tabs';

/** At most 5 frames a second. */
const FRAME_INTERVAL_MS = 200;
/** A finger down is lifted when the phone says nothing of it for this long: its `up` was lost. */
const FINGER_SILENT_MS = 3 * FINGER_REPEAT_MS;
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
/** How long a pasted link may take to answer before what the person does next is played anyway. */
const OPEN_LINK_WAIT_MS = 10_000;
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

/** Leaves in `el` the focused element: into open shadow roots and same-origin frames; a cross-origin one stays the frame itself. */
const FIND_FOCUSED = `let el = document.activeElement;
  for (let depth = 0; el && depth < 32; depth++) {
    if (el.shadowRoot && el.shadowRoot.activeElement) { el = el.shadowRoot.activeElement; continue; }
    let inner = null;
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') { try { inner = el.contentDocument && el.contentDocument.activeElement; } catch (e) {} }
    if (inner) { el = inner; continue; }
    break;
  }`;

/**
 * What the focused element is, without reading what it holds; a cross-origin frame (a CAPTCHA) is not editable, and the
 * phone has a keyboard button for it.
 */
const FOCUS_EXPRESSION = `(() => {
  ${FIND_FOCUSED}
  if (!el) return { editable: false, password: false };
  if (el.tagName === 'TEXTAREA') return { editable: !el.disabled && !el.readOnly, password: false };
  if (el.tagName === 'INPUT') {
    const type = String(el.type || 'text').toLowerCase();
    const notText = ['button', 'checkbox', 'color', 'date', 'datetime-local', 'file', 'hidden', 'image', 'month', 'radio', 'range', 'reset', 'submit', 'time'];
    return { editable: !notText.includes(type) && !el.disabled && !el.readOnly, password: type === 'password' };
  }
  return { editable: el.isContentEditable === true, password: false };
})()`;

/**
 * Brings the field being typed in back into sight, once the keyboard has taken part of the page's room: Chromium
 * leaves it where it was, below the end. One already in sight stays.
 */
const REVEAL_FOCUSED_EXPRESSION = `(() => {
  ${FIND_FOCUSED}
  if (!el || !el.matches('input, textarea, iframe, [contenteditable]')) return;
  if (el.scrollIntoViewIfNeeded) el.scrollIntoViewIfNeeded(true);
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
  /** The URL and title now of the window the phone sees. */
  page(): Promise<{ url: string; title: string }>;
  /** When the last input the phone sent was played (by `now`), or null if none was. */
  lastInputAt(): number | null;
  /** In every window shown: empties its password fields, ends the screencast, undoes the phone emulation and detaches. Stops hearing the phone. */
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
  popup?: true;
}

/** Attaches to the newest open tab and streams it once the phone says `hello`. */
export async function startStreamer(cdp: Cdp, link: RelayLink, opts: StreamerOptions = {}): Promise<Streamer> {
  const now = opts.now ?? Date.now;
  const onError = opts.onError ?? ((what, error) => log.error('runner.handoff.stream.failed', { what, error }));

  let stopped = false;
  /** The window the phone sees; null once it closed, until there is another. */
  let shown: Tab | null = null;
  // Calls to Chromium for the phone run one after another, in the order they came, once the windows are known: one may
  // open or close while they are being listed.
  let start = () => {};
  let queue = new Promise<void>((resolve) => (start = resolve));
  const enqueue = (what: string, work: () => Promise<void>) => {
    queue = queue.then(work).catch((e) => {
      // A window that closes under a touch («Entrar» closes it) is no failure: the phone is already on its way back.
      if (!(e instanceof TabClosed)) onError(what, e);
    });
  };

  const tabs = await followTabs(cdp, {
    opened: (id) => enqueue('showing a new window', async () => show(await tabs.attach(id))),
    closed: (tab) => {
      if (tab !== shown) return;
      hide();
      enqueue('going back from a closed window', async () => {
        if (shown) return;
        const back = await tabs.backFrom(tab.id);
        if (back) await show(await tabs.attach(back));
      });
    },
  });

  shown = tabs.first;
  start();
  /** The phone's screen, from its last hello. */
  let phone: HelloMessage | null = null;
  /** The screen `shown` is emulating, once that succeeded: until then no input is played. */
  let viewport: HelloMessage | null = null;
  /** The person's finger, down on a window since a `down`, and the timer that lifts it when nothing more is heard. */
  let finger: { tab: Tab; silent?: ReturnType<typeof setTimeout> } | null = null;
  /** The field the phone shows its own control for. */
  let control: { id: number; tab: Tab; objectId: string; kind: Described['kind'] } | null = null;
  let lastControl = 0;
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

  /**
   * One at a time: while Chromium takes a screenshot of a scaled tab it changes the tab's emulation and then puts back
   * the one there was, so a touch played meanwhile lands at half its coordinates and a new size is undone. One that
   * hangs holds the rest up for a second at most.
   */
  let turn: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = turn.then(work);
    turn = withinTime(mine, SCREENSHOT_WAIT_MS).catch(() => {});
    return mine;
  };

  /** The tab now, sharp; `frame`'s own image when a screenshot is too big for the relay or does not come. */
  const sharp = async (tab: Tab, frame: Frame): Promise<Frame> => {
    try {
      for (const quality of [JPEG_QUALITY, JPEG_QUALITY_WHEN_BIG]) {
        const { data } = await exclusive(() =>
          withinTime(tab.call<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true }), SCREENSHOT_WAIT_MS, 'Page.captureScreenshot'),
        );
        if (data.length <= MAX_FRAME_CHARS) return { ...frame, jpeg: data };
      }
    } catch (e) {
      if (!stopped && !(e instanceof TabClosed)) onError('Page.captureScreenshot', e);
    }
    return frame;
  };

  const flush = () => {
    if (stopped || capturing || !pending || !latest || !shown) return;
    const tab = shown;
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
    void sharp(tab, latest).then((frame) => {
      capturing = false;
      if (stopped) return;
      if (tab === shown) send(tabs.isPopup(tab) ? { ...frame, popup: true } : frame);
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
    if (stopped || !shown || from !== shown.sessionId) return;
    shown.call('Page.screencastFrameAck', { sessionId: params.sessionId }).catch((e) => {
      if (!(e instanceof TabClosed)) onError('Page.screencastFrameAck', e);
    });
    latest = { jpeg: params.data, width: params.metadata.deviceWidth, height: params.metadata.deviceHeight };
    pending = true;
    flush();
  });

  /** The phone sees no window: nothing of the one before is sent, nor any touch played, until the next is shown. */
  const hide = () => {
    shown = null;
    viewport = null;
    control = null;
    latest = null;
    pending = false;
  };

  /** Sizes a window to the phone and streams it. Noted only once Chromium took it all: one that failed is tried again on the next hello. */
  const emulate = async (tab: Tab, screen: HelloMessage) => {
    await exclusive(() =>
      tab.call('Emulation.setDeviceMetricsOverride', { width: screen.width, height: screen.height, deviceScaleFactor: Math.min(screen.dpr, MAX_FRAME_SCALE), mobile: true }),
    );
    await tab.call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: MAX_TOUCH_POINTS });
    // Chromium refuses to start one already going, and this one is of another size.
    if (tab === shown && viewport) await tab.call('Page.stopScreencast');
    await tab.call('Page.startScreencast', { format: 'jpeg', quality: JPEG_QUALITY, maxWidth: screen.width, maxHeight: screen.height });
    if (tab === shown) viewport = screen;
  };

  /** The phone goes to another window; the one before stays open behind it. */
  const show = async (tab: Tab) => {
    if (stopped || tab === shown) return;
    await liftFinger();
    const before = shown;
    hide();
    shown = tab;
    await before?.call('Page.stopScreencast').catch((e: unknown) => {
      if (!(e instanceof TabClosed)) onError('Page.stopScreencast', e);
    });
    await tab.call('Page.bringToFront');
    if (phone) await emulate(tab, phone);
    await sendFocus(tab);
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
    phone = { width: hello.width, height: hello.height, dpr: hello.dpr };
    enqueue('emulating the phone', async () => {
      if (!shown || !phone) return;
      if (viewport && viewport.width === phone.width && viewport.height === phone.height && viewport.dpr === phone.dpr) return;
      const tab = shown;
      const shrunk = viewport !== null && phone.height < viewport.height;
      await emulate(tab, phone);
      if (shrunk) await tab.call('Runtime.evaluate', { expression: REVEAL_FOCUSED_EXPRESSION });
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

  const sendFocus = async (tab: Tab) => {
    const { result } = await tab.call<{ result: { value?: unknown } }>('Runtime.evaluate', { expression: FOCUS_EXPRESSION, returnByValue: true });
    const value = result.value as { editable?: unknown; password?: unknown } | undefined;
    await link.send('focus', { editable: value?.editable === true, password: value?.password === true });
  };

  /**
   * The person tapped a `<select>` or a date field: tells the phone what it holds, so it shows its own control. False
   * for anything else, which gets the tap.
   */
  const openControl = async (tab: Tab, point: { x: number; y: number }): Promise<boolean> => {
    const { result, exceptionDetails } = await exclusive(() =>
      tab.call<{ result: { objectId?: string }; exceptionDetails?: unknown }>('Runtime.evaluate', { expression: controlAtExpression(point.x, point.y) }),
    );
    if (exceptionDetails || !result.objectId) return false;
    const { objectId } = result;
    const described = await tab.call<{ result: { value?: Described }; exceptionDetails?: unknown }>('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: DESCRIBE_FUNCTION,
      returnByValue: true,
    });
    const value = described.result.value;
    if (described.exceptionDetails || !value) return false;
    control = { id: ++lastControl, tab, objectId, kind: value.kind };
    await sendFocus(tab);
    await link.send('control', { id: control.id, ...value });
    return true;
  };

  /** Sets in the page what the person picked or wrote, if it is for the last control shown. */
  const setControl = async (id: number, kind: Described['kind'], functionDeclaration: string, value: unknown) => {
    if (!control || control.id !== id || control.kind !== kind) return;
    const { tab, objectId } = control;
    control = null;
    await tab.call('Runtime.callFunctionOn', { objectId, functionDeclaration, arguments: [{ value }] });
  };

  /** Opens in the window the link the person pasted, or says it is not of a site open here. */
  const openLink = async (tab: Tab, pasted: string) => {
    const url = linkToOpen(pasted, (await cdp.pages()).map((p) => p.url));
    await link.send('link', { opened: url !== null });
    if (!url) return;
    control = null;
    await withinTime(tab.call('Page.navigate', { url }), OPEN_LINK_WAIT_MS, 'Page.navigate');
    await sendFocus(tab);
  };

  const touch = (tab: Tab, type: 'touchStart' | 'touchMove' | 'touchEnd', point?: { x: number; y: number }) =>
    exclusive(() => tab.call('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: point.x, y: point.y }] : [] }));

  const liftFinger = async () => {
    if (!finger) return;
    const { tab, silent } = finger;
    finger = null;
    clearTimeout(silent);
    await touch(tab, 'touchEnd').catch((e: unknown) => {
      if (!(e instanceof TabClosed)) throw e;
    });
  };

  /** The finger was heard of: it is lifted if it goes silent. */
  const fingerHeard = () => {
    if (!finger) return;
    clearTimeout(finger.silent);
    finger.silent = setTimeout(() => enqueue('lifting a silent finger', liftFinger), FINGER_SILENT_MS);
  };

  const play = async (tab: Tab, input: InputMessage) => {
    // What was meant for a window is never played in another: a password typed as one closes must not land behind it.
    if (stopped || tab !== shown) return;
    switch (input.kind) {
      case 'down':
        await liftFinger();
        finger = { tab };
        fingerHeard();
        await touch(tab, 'touchStart', input);
        return;
      case 'move':
        if (finger?.tab !== tab) return;
        fingerHeard();
        await touch(tab, 'touchMove', input);
        return;
      case 'up':
        if (finger?.tab !== tab) return;
        await liftFinger();
        await sendFocus(tab);
        return;
      case 'tap':
        await liftFinger();
        if (await openControl(tab, input)) return;
        await touch(tab, 'touchStart', input);
        await touch(tab, 'touchEnd');
        await sendFocus(tab);
        return;
      case 'press':
        await touch(tab, 'touchStart', input);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, PRESS_MS);
          liftPress = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        liftPress = null;
        await touch(tab, 'touchEnd');
        return;
      case 'wheel':
        await exclusive(() => tab.call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: input.x, y: input.y, deltaX: input.dx, deltaY: input.dy }));
        return;
      case 'text':
        await tab.call('Input.insertText', { text: input.text });
        return;
      case 'key': {
        const { code, text } = KEYS[input.key];
        const key = { key: input.key, code: input.key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
        await tab.call('Input.dispatchKeyEvent', { type: 'keyDown', ...key, ...(text ? { text } : {}) });
        await tab.call('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
        // Tab and Enter move the focus: the phone learns whether it now sits on a password field.
        await sendFocus(tab);
        return;
      }
      case 'choose':
        return setControl(input.control, 'select', CHOOSE_FUNCTION, input.options);
      case 'fill':
        return setControl(input.control, 'date', FILL_FUNCTION, input.value);
      case 'close':
        if (tabs.isPopup(tab)) await cdp.send('Target.closeTarget', { targetId: tab.id });
        return;
      case 'open':
        await liftFinger();
        return openLink(tab, input.url);
    }
  };

  link.on('input', (input) => {
    if (stopped || !shown || !viewport || !isPlayable(input, viewport)) return;
    lastInput = now();
    const tab = shown;
    enqueue(`playing a ${input.kind}`, () => play(tab, input));
  });

  let stopping: Promise<void> | null = null;

  return {
    async page() {
      if (!shown) {
        const [newest] = await cdp.pages();
        return { url: newest?.url ?? '', title: newest?.title ?? '' };
      }
      const { targetInfo } = await cdp.send<{ targetInfo: { url: string; title: string } }>('Target.getTargetInfo', { targetId: shown.id });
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
        await withinTime(liftFinger(), STOP_WAIT_MS, 'Input.dispatchTouchEvent').catch((e: unknown) => failures.push(e));
        const undo = (method: string, params: object, session?: string) =>
          withinTime(cdp.send(method, params, session), STOP_WAIT_MS, method).catch((e: unknown) => failures.push(e));
        // At once, not one window after another: one that hangs must not use up the others' time.
        await Promise.all(
          tabs.attached().map(async ({ sessionId }) => {
            await undo('Runtime.evaluate', { expression: CLEAR_PASSWORDS_EXPRESSION }, sessionId);
            await undo('Page.stopScreencast', {}, sessionId);
            await undo('Emulation.clearDeviceMetricsOverride', {}, sessionId);
            await undo('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId);
            await undo('Target.detachFromTarget', { sessionId });
          }),
        );
        await withinTime(tabs.stop(), STOP_WAIT_MS, 'Target.setDiscoverTargets').catch((e: unknown) => failures.push(e));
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
    case 'down':
    case 'move':
    case 'press':
      return inside();
    case 'up':
      return true;
    case 'wheel':
      return inside() && isNumber(input.dx) && isNumber(input.dy);
    case 'text':
      return typeof input.text === 'string' && input.text.length > 0 && input.text.length <= MAX_TEXT_INPUT;
    case 'key':
      return typeof input.key === 'string' && Object.hasOwn(KEYS, input.key);
    case 'choose':
      return isNumber(input.control) && Array.isArray(input.options) && input.options.every((i) => Number.isInteger(i) && i >= 0);
    case 'fill':
      return isNumber(input.control) && typeof input.value === 'string' && DATE_VALUE.test(input.value);
    case 'close':
      return true;
    case 'open':
      return typeof input.url === 'string' && input.url.length <= MAX_LINK;
    default:
      return false;
  }
}

function isNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}
