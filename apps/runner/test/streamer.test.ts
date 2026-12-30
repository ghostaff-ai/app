import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_TEXT_INPUT, MAX_UNSEEN, type FrameMessage, type PhoneToRunner, type RunnerToPhone } from '@ghostaff/shared';
import type { Cdp, PageTarget } from '../src/cdp';
import type { RelayLink } from '../src/relay';
import { MAX_FRAME_CHARS, startStreamer } from '../src/streamer';

const SESSION = 'session-1';

type Call = { method: string; params: unknown; sessionId?: string };

/** Records every CDP call and lets a test emit CDP events, as Chromium would on the flat session. */
class FakeCdp implements Cdp {
  calls: Call[] = [];
  targets: PageTarget[] = [{ id: 'tab-1', url: 'https://example.com/login', title: 'Login' }];
  focused = { editable: true, password: false };
  /** What the tab shows now: a screenshot returns it. */
  shown = '';
  /** A screenshot's answer when it is not just what is shown. */
  screenshot: ((quality: number) => Promise<{ data: string }>) | null = null;
  private listeners = new Map<string, Set<(params: any, sessionId?: string) => void>>();

  async send(method: string, params?: object, sessionId?: string): Promise<any> {
    this.calls.push({ method, params, sessionId });
    if (method === 'Target.attachToTarget') return { sessionId: SESSION };
    if (method === 'Runtime.evaluate') return { result: { type: 'object', value: this.focused } };
    if (method === 'Page.captureScreenshot') return this.screenshot?.((params as { quality: number }).quality) ?? { data: this.shown };
    if (method === 'Target.getTargetInfo') return { targetInfo: { targetId: 'tab-1', type: 'page', url: 'https://example.com/done', title: 'Hecho' } };
    return {};
  }

  on(event: string, cb: (params: any, sessionId?: string) => void): () => void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(cb);
    this.listeners.set(event, set);
    return () => set.delete(cb);
  }

  async pages(): Promise<PageTarget[]> {
    return this.targets;
  }

  async close(): Promise<void> {}

  emit(event: string, params: unknown, sessionId = SESSION) {
    for (const cb of this.listeners.get(event) ?? []) cb(params, sessionId);
  }

  /** The page repaints: a screenshot shows `data`, and the screencast sends its own, blurry, frame of it. */
  frame(data: string, n: number) {
    this.shown = data;
    this.emit('Page.screencastFrame', { data: `1x ${data}`, sessionId: n, metadata: { deviceWidth: 390, deviceHeight: 844 } });
  }

  methods(prefix = '') {
    return this.calls.filter((c) => c.method.startsWith(prefix));
  }
}

type Sent = { event: keyof RunnerToPhone; payload: any };

/** The runner's end of the channel: records what was sent; `fail` makes the next sends reject, as realtime-js's 'timed out'. */
class FakeLink implements RelayLink {
  sent: Sent[] = [];
  fail = false;
  /** Sends that never settle, as on a channel that dropped mid-send. */
  hang = false;
  private handlers = new Map<string, Array<(payload: any) => void>>();

  async send<E extends keyof RunnerToPhone>(event: E, payload: RunnerToPhone[E]): Promise<void> {
    if (this.fail) throw new Error(`relay send of ${event} failed: timed out`);
    if (this.hang) return new Promise(() => {});
    this.sent.push({ event, payload });
  }

  on<E extends keyof PhoneToRunner>(event: E, cb: (payload: PhoneToRunner[E]) => void): void {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]);
  }

  async close(): Promise<void> {}

  emit<E extends keyof PhoneToRunner>(event: E, payload: PhoneToRunner[E] | unknown) {
    for (const cb of this.handlers.get(event) ?? []) cb(payload);
  }

  frames(): FrameMessage[] {
    return this.sent.filter((s) => s.event === 'frame').map((s) => s.payload);
  }
}

const HELLO = { width: 390, height: 844, dpr: 3 };

async function start(o: { now?: () => number } = {}) {
  const cdp = new FakeCdp();
  const link = new FakeLink();
  const onError = vi.fn();
  const streamer = await startStreamer(cdp, link, { ...o, onError });
  return { cdp, link, streamer, onError };
}

async function started(o: { now?: () => number } = {}) {
  const s = await start(o);
  s.link.emit('hello', HELLO);
  await vi.advanceTimersByTimeAsync(0);
  return s;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('startStreamer', () => {
  it('streams the newest open page target, attached as a flat session', async () => {
    const cdp = new FakeCdp();
    cdp.targets = [
      { id: 'newest', url: 'https://b.example', title: 'B' },
      { id: 'older', url: 'https://a.example', title: 'A' },
    ];
    await startStreamer(cdp, new FakeLink());
    expect(cdp.calls[0]).toEqual({ method: 'Target.attachToTarget', params: { targetId: 'newest', flatten: true }, sessionId: undefined });
  });

  it('refuses to start without an open tab', async () => {
    const cdp = new FakeCdp();
    cdp.targets = [];
    await expect(startStreamer(cdp, new FakeLink())).rejects.toThrow(/no open tab/);
  });

  it('sizes the tab to the phone on hello and starts the screencast, never past twice its pixels', async () => {
    const { cdp } = await started();
    expect(cdp.calls.slice(1)).toEqual([
      { method: 'Emulation.setDeviceMetricsOverride', params: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId: SESSION },
      { method: 'Emulation.setTouchEmulationEnabled', params: { enabled: true, maxTouchPoints: 5 }, sessionId: SESSION },
      { method: 'Page.startScreencast', params: { format: 'jpeg', quality: 60, maxWidth: 390, maxHeight: 844 }, sessionId: SESSION },
    ]);
  });

  it('acks every screencast frame and sends at most one frame per 200 ms, the newest', async () => {
    const { cdp, link } = await started();
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(50);
    cdp.frame('f2', 2);
    await vi.advanceTimersByTimeAsync(50);
    cdp.frame('f3', 3);
    await vi.advanceTimersByTimeAsync(0);

    expect(cdp.methods('Page.screencastFrameAck')).toEqual([1, 2, 3].map((n) => ({ method: 'Page.screencastFrameAck', params: { sessionId: n }, sessionId: SESSION })));
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1']);

    await vi.advanceTimersByTimeAsync(99);
    expect(link.frames()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f3']);
    expect(link.frames()[1]).toEqual({ seq: 2, jpeg: 'f3', width: 390, height: 844 });

    await vi.advanceTimersByTimeAsync(1000);
    expect(link.frames()).toHaveLength(2);
  });

  it('sends a screenshot of the tab, sharp, not the screencast’s own frame', async () => {
    const { cdp, link } = await started();
    cdp.frame('nítida', 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Page.captureScreenshot')).toEqual([
      { method: 'Page.captureScreenshot', params: { format: 'jpeg', quality: 60, optimizeForSpeed: true }, sessionId: SESSION },
    ]);
    expect(link.frames()).toEqual([{ seq: 1, jpeg: 'nítida', width: 390, height: 844 }]);
  });

  it('a phone of 1× is not sent more pixels than it has', async () => {
    const { cdp, link } = await start();
    link.emit('hello', { width: 1200, height: 800, dpr: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Emulation.setDeviceMetricsOverride')[0]!.params).toEqual({ width: 1200, height: 800, deviceScaleFactor: 1, mobile: true });
  });

  it('a screenshot too big for the relay is taken again with less quality, and past that the screencast’s frame goes', async () => {
    const { cdp, link } = await started();
    const big = 'x'.repeat(MAX_FRAME_CHARS + 1);
    const fits = 'y'.repeat(MAX_FRAME_CHARS);
    cdp.screenshot = async (quality) => ({ data: quality === 60 ? big : fits });
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames().map((f) => f.jpeg)).toEqual([fits]);

    cdp.screenshot = async () => ({ data: big });
    cdp.frame('f2', 2);
    await vi.advanceTimersByTimeAsync(200);
    expect(link.frames().map((f) => f.jpeg)).toEqual([fits, '1x f2']);
  });

  it('a page that does not answer the screenshot still shows, by the screencast’s frame, and says so', async () => {
    const { cdp, link, onError } = await started();
    cdp.screenshot = () => new Promise(() => {});
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(999);
    expect(link.frames()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['1x f1']);
    expect(onError).toHaveBeenCalledWith('Page.captureScreenshot', expect.any(Error));
  });

  it('takes one screenshot at a time; a repaint meanwhile gets its own after it', async () => {
    const { cdp, link } = await started();
    let answer: (v: { data: string }) => void = () => {};
    cdp.screenshot = () => new Promise((resolve) => (answer = resolve));
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(300);
    cdp.frame('f2', 2);
    await vi.advanceTimersByTimeAsync(300);
    expect(cdp.methods('Page.captureScreenshot')).toHaveLength(1);
    cdp.screenshot = null;
    answer({ data: 'f1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2']);
  });

  it('a screenshot that comes back after stop is not sent', async () => {
    const { cdp, link, streamer } = await started();
    let answer: (v: { data: string }) => void = () => {};
    cdp.screenshot = () => new Promise((resolve) => (answer = resolve));
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(0);
    await streamer.stop();
    answer({ data: 'tarde' });
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames()).toEqual([]);
  });

  it('ignores frames of another session', async () => {
    const { cdp, link } = await started();
    cdp.emit('Page.screencastFrame', { data: 'other', sessionId: 9, metadata: { deviceWidth: 390, deviceHeight: 844 } }, 'session-of-playwright');
    await vi.advanceTimersByTimeAsync(500);
    expect(link.frames()).toEqual([]);
    expect(cdp.methods('Page.screencastFrameAck')).toEqual([]);
  });

  it('never more than two frames unseen', async () => {
    const { cdp, link } = await started();
    for (let n = 1; n <= 6; n++) {
      cdp.frame(`f${n}`, n);
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(MAX_UNSEEN).toBe(2);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2']);

    link.emit('seen', { seq: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2', 'f6']);

    cdp.frame('f7', 7);
    await vi.advanceTimersByTimeAsync(1000);
    expect(link.frames()).toHaveLength(3);

    link.emit('seen', { seq: 3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2', 'f6', 'f7']);
  });

  it('a lost seen does not freeze the stream: a frame unseen for 3 s stops counting', async () => {
    const { cdp, link } = await started();
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(1_000);
    cdp.frame('f2', 2);
    await vi.advanceTimersByTimeAsync(200);
    // The page stops repainting: f3 waits, and no `seen` ever comes back.
    cdp.frame('f3', 3);
    await vi.advanceTimersByTimeAsync(1_799);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2']);
    // f1 was sent 3 s ago.
    await vi.advanceTimersByTimeAsync(1);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2', 'f3']);
    // f2 (sent at 1 s) still counts, with f3: two unseen until it too is 3 s old.
    cdp.frame('f4', 4);
    await vi.advanceTimersByTimeAsync(999);
    expect(link.frames()).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2', 'f3', 'f4']);
  });

  it('a seen that comes while waiting on an old frame sends the newest at the next 200 ms, not when the old one goes stale', async () => {
    const { cdp, link } = await started();
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(100);
    cdp.frame('f2', 2);
    await vi.advanceTimersByTimeAsync(100);
    cdp.frame('f3', 3);
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2']);
    link.emit('seen', { seq: 2 });
    await vi.advanceTimersByTimeAsync(199);
    expect(link.frames()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2', 'f3']);
  });

  it('drops a frame whose send failed, without counting it unseen, and sends the latest on the next tick', async () => {
    const { cdp, link } = await started();
    link.fail = true;
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(0);
    cdp.frame('f2', 2);
    await vi.advanceTimersByTimeAsync(200);
    await vi.advanceTimersByTimeAsync(200);
    expect(link.frames()).toEqual([]);

    link.fail = false;
    await vi.advanceTimersByTimeAsync(200);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f2']);
    cdp.frame('f3', 3);
    await vi.advanceTimersByTimeAsync(200);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f2', 'f3']);
  });

  it('a second hello re-sends the last frame', async () => {
    const { cdp, link } = await started();
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(200);
    cdp.frame('f2', 2);
    await vi.advanceTimersByTimeAsync(200);
    cdp.frame('f3', 3);
    await vi.advanceTimersByTimeAsync(10);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2']);

    link.emit('hello', HELLO);
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2', 'f3']);
    // Same screen: the tab is not resized again, nor the screencast restarted.
    expect(cdp.methods('Page.startScreencast')).toHaveLength(1);
    expect(cdp.methods('Emulation.setDeviceMetricsOverride')).toHaveLength(1);

    link.emit('hello', HELLO);
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f1', 'f2', 'f3', 'f3']);
  });

  it('a hello after sends that never settled still gets a frame at once', async () => {
    const { cdp, link } = await started();
    link.hang = true;
    cdp.frame('f1', 1);
    await vi.advanceTimersByTimeAsync(200);
    cdp.frame('f2', 2);
    await vi.advanceTimersByTimeAsync(200);
    cdp.frame('f3', 3);
    await vi.advanceTimersByTimeAsync(200);
    link.hang = false;
    expect(link.frames()).toEqual([]);

    link.emit('hello', HELLO);
    await vi.advanceTimersByTimeAsync(0);
    expect(link.frames().map((f) => f.jpeg)).toEqual(['f3']);
  });

  it('takes the largest phone screen it allows', async () => {
    const { cdp, link } = await start();
    link.emit('hello', { width: 2000, height: 2000, dpr: 4 });
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Emulation.setDeviceMetricsOverride')).toHaveLength(1);
  });

  it('a phone emulation that failed is tried again on the next hello, and plays no input meanwhile', async () => {
    const cdp = new FakeCdp();
    const link = new FakeLink();
    const onError = vi.fn();
    const send = cdp.send.bind(cdp);
    let failOnce = true;
    cdp.send = async (method, params, sessionId) => {
      if (method === 'Emulation.setDeviceMetricsOverride' && failOnce) {
        failOnce = false;
        cdp.calls.push({ method, params, sessionId });
        throw new Error('Emulation.setDeviceMetricsOverride: Target closed');
      }
      return send(method, params, sessionId);
    };
    await startStreamer(cdp, link, { onError });
    link.emit('hello', HELLO);
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    link.emit('input', { kind: 'tap', x: 10, y: 10 });
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Input.')).toEqual([]);

    link.emit('hello', HELLO);
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Emulation.setDeviceMetricsOverride')).toHaveLength(2);
    expect(cdp.methods('Page.startScreencast')).toHaveLength(1);
    link.emit('input', { kind: 'tap', x: 10, y: 10 });
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Input.')).toHaveLength(2);
  });

  it('resizes the tab when a hello brings another screen', async () => {
    const { cdp, link } = await started();
    link.emit('hello', { width: 844, height: 390, dpr: 3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Emulation.setDeviceMetricsOverride').at(-1)!.params).toEqual({ width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
    expect(cdp.methods('Page.startScreencast').at(-1)!.params).toEqual({ format: 'jpeg', quality: 60, maxWidth: 844, maxHeight: 390 });
  });

  it('drops a malformed hello', async () => {
    const { cdp, link } = await start();
    for (const bad of [
      { width: 0, height: 844, dpr: 3 },
      { width: 390, height: 'x', dpr: 3 },
      { width: 390, height: 844, dpr: Infinity },
      null,
      // No phone is this big: a screenshot of 4002×1688 or a tab of 5× would only cost the runner.
      { width: 2001, height: 844, dpr: 3 },
      { width: 390, height: 2001, dpr: 3 },
      { width: 390, height: 844, dpr: 4.5 },
    ]) {
      link.emit('hello', bad);
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Emulation')).toEqual([]);
  });

  it('plays a tap as touchStart then touchEnd, then tells the phone what is focused', async () => {
    const { cdp, link } = await started();
    cdp.focused = { editable: true, password: true };
    link.emit('input', { kind: 'tap', x: 120, y: 300 });
    await vi.advanceTimersByTimeAsync(0);
    const touches = cdp.methods('Input.');
    expect(touches).toEqual([
      { method: 'Input.dispatchTouchEvent', params: { type: 'touchStart', touchPoints: [{ x: 120, y: 300 }] }, sessionId: SESSION },
      { method: 'Input.dispatchTouchEvent', params: { type: 'touchEnd', touchPoints: [] }, sessionId: SESSION },
    ]);
    const evaluate = cdp.methods('Runtime.evaluate');
    expect(evaluate).toHaveLength(1);
    expect(cdp.calls.indexOf(evaluate[0]!)).toBeGreaterThan(cdp.calls.indexOf(touches[1]!));
    expect(evaluate[0]!.sessionId).toBe(SESSION);
    expect(link.sent.filter((s) => s.event === 'focus')).toEqual([{ event: 'focus', payload: { editable: true, password: true } }]);
  });

  it('never reads the focused field’s value', async () => {
    const { cdp, link } = await started();
    link.emit('input', { kind: 'tap', x: 10, y: 10 });
    await vi.advanceTimersByTimeAsync(0);
    const { expression, returnByValue } = cdp.methods('Runtime.evaluate')[0]!.params as { expression: string; returnByValue: boolean };
    expect(returnByValue).toBe(true);
    expect(expression).not.toMatch(/\.value\b|innerText|textContent|innerHTML|getAttribute\(\s*['"]value/);
  });

  it('plays a press as touchStart, then touchEnd 600 ms later', async () => {
    const { cdp, link } = await started();
    link.emit('input', { kind: 'press', x: 50, y: 60 });
    await vi.advanceTimersByTimeAsync(599);
    expect(cdp.methods('Input.')).toEqual([{ method: 'Input.dispatchTouchEvent', params: { type: 'touchStart', touchPoints: [{ x: 50, y: 60 }] }, sessionId: SESSION }]);
    await vi.advanceTimersByTimeAsync(1);
    expect(cdp.methods('Input.').map((c) => (c.params as { type: string }).type)).toEqual(['touchStart', 'touchEnd']);
  });

  it('plays a wheel at once as a mouse wheel at that point', async () => {
    const { cdp, link } = await started();
    link.emit('input', { kind: 'wheel', x: 200, y: 400, dx: 0, dy: 300 });
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Input.')).toEqual([
      { method: 'Input.dispatchMouseEvent', params: { type: 'mouseWheel', x: 200, y: 400, deltaX: 0, deltaY: 300 }, sessionId: SESSION },
    ]);
  });

  it('types text with insertText, up to the most one input carries', async () => {
    const { cdp, link } = await started();
    link.emit('input', { kind: 'text', text: 'hola' });
    link.emit('input', { kind: 'text', text: 'x'.repeat(MAX_TEXT_INPUT) });
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.methods('Input.')).toEqual([
      { method: 'Input.insertText', params: { text: 'hola' }, sessionId: SESSION },
      { method: 'Input.insertText', params: { text: 'x'.repeat(MAX_TEXT_INPUT) }, sessionId: SESSION },
    ]);
  });

  it('presses Enter, Backspace and Tab as keyDown and keyUp with their key codes', async () => {
    const { cdp, link } = await started();
    for (const key of ['Enter', 'Backspace', 'Tab'] as const) link.emit('input', { kind: 'key', key });
    await vi.advanceTimersByTimeAsync(0);
    const keys = cdp.methods('Input.dispatchKeyEvent').map((c) => c.params as Record<string, unknown>);
    expect(keys.map((k) => [k.type, k.key, k.code, k.windowsVirtualKeyCode, k.nativeVirtualKeyCode])).toEqual([
      ['keyDown', 'Enter', 'Enter', 13, 13],
      ['keyUp', 'Enter', 'Enter', 13, 13],
      ['keyDown', 'Backspace', 'Backspace', 8, 8],
      ['keyUp', 'Backspace', 'Backspace', 8, 8],
      ['keyDown', 'Tab', 'Tab', 9, 9],
      ['keyUp', 'Tab', 'Tab', 9, 9],
    ]);
    // Enter carries its character, so a form submits as on a keyboard.
    expect(keys[0]!.text).toBe('\r');
  });

  it('drops any other key, a text over the limit, a point outside the viewport and anything before hello', async () => {
    const { cdp, link } = await start();
    link.emit('input', { kind: 'tap', x: 10, y: 10 });
    await vi.advanceTimersByTimeAsync(0);
    link.emit('hello', HELLO);
    await vi.advanceTimersByTimeAsync(0);
    const dropped: unknown[] = [
      { kind: 'key', key: 'Escape' },
      { kind: 'key', key: 'a' },
      { kind: 'text', text: 'x'.repeat(MAX_TEXT_INPUT + 1) },
      { kind: 'text', text: '' },
      { kind: 'text', text: 42 },
      { kind: 'tap', x: 390, y: 10 },
      { kind: 'tap', x: 10, y: 844 },
      { kind: 'tap', x: -1, y: 10 },
      { kind: 'press', x: 10, y: Number.NaN },
      { kind: 'wheel', x: 10, y: 900, dx: 0, dy: 10 },
      { kind: 'wheel', x: 10, y: 10, dx: 0, dy: 'down' },
      { kind: 'drag', x: 10, y: 10 },
      null,
    ];
    for (const input of dropped) link.emit('input', input);
    await vi.advanceTimersByTimeAsync(1000);
    expect(cdp.methods('Input.')).toEqual([]);
    expect(cdp.methods('Runtime.')).toEqual([]);
  });

  it('knows when the last input came, counting only the ones played', async () => {
    let t = 1_000;
    const { link, streamer } = await started({ now: () => t });
    expect(streamer.lastInputAt()).toBeNull();
    t = 5_000;
    link.emit('input', { kind: 'text', text: 'a' });
    t = 6_000;
    link.emit('input', { kind: 'key', key: 'Escape' } as unknown);
    await vi.advanceTimersByTimeAsync(0);
    expect(streamer.lastInputAt()).toBe(5_000);
  });

  it('reads the page’s URL and title', async () => {
    const { cdp, streamer } = await started();
    expect(await streamer.page()).toEqual({ url: 'https://example.com/done', title: 'Hecho' });
    expect(cdp.methods('Target.getTargetInfo')[0]!.params).toEqual({ targetId: 'tab-1' });
  });

  it('reports a failed input without crashing', async () => {
    const { cdp, link, onError } = await started();
    const send = cdp.send.bind(cdp);
    cdp.send = async (method, params, sessionId) => {
      if (method === 'Input.insertText') throw new Error('Input.insertText: Session with given id not found.');
      return send(method, params, sessionId);
    };
    link.emit('input', { kind: 'text', text: 'secreto' });
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onError.mock.calls)).not.toContain('secreto');
  });

  it('stop ends the screencast and undoes the emulation, then hears nothing more', async () => {
    const { cdp, link, streamer } = await started();
    await streamer.stop();
    expect(cdp.calls.slice(4).map((c) => [c.method, c.params, c.sessionId])).toEqual([
      ['Runtime.evaluate', { expression: expect.stringContaining('password') }, SESSION],
      ['Page.stopScreencast', {}, SESSION],
      ['Emulation.clearDeviceMetricsOverride', {}, SESSION],
      ['Emulation.setTouchEmulationEnabled', { enabled: false }, SESSION],
      ['Target.detachFromTarget', { sessionId: SESSION }, undefined],
    ]);
    const before = cdp.calls.length;
    cdp.frame('late', 1);
    link.emit('input', { kind: 'text', text: 'late' });
    link.emit('hello', HELLO);
    await vi.advanceTimersByTimeAsync(1000);
    expect(cdp.calls.length).toBe(before);
    expect(link.sent).toEqual([]);
    await streamer.stop();
    expect(cdp.calls.length).toBe(before);
  });

  it('stop empties the page’s password fields, and only those that hold something, without reading any out', async () => {
    const { cdp, streamer } = await started();
    await streamer.stop();
    const clearing = cdp.methods('Runtime.evaluate')[0]!.params as { expression: string; returnByValue?: boolean };
    expect(clearing.returnByValue).toBeUndefined();

    /** Just enough of a DOM for the expression: elements, their open shadow roots and frames. */
    class El {
      events: string[] = [];
      shadowRoot: Root | null = null;
      constructor(
        public tagName: string,
        public type = '',
        public value = '',
        private frame: (() => Root) | null = null,
      ) {}
      get contentDocument() {
        return this.frame?.() ?? null;
      }
      dispatchEvent(e: { type: string }) {
        this.events.push(e.type);
      }
    }
    class Root {
      constructor(public all: El[]) {}
      querySelectorAll(selector: string) {
        return selector === 'input' ? this.all.filter((e) => e.tagName === 'INPUT') : this.all;
      }
    }
    const typed = new El('INPUT', 'password', 'secreto');
    const empty = new El('INPUT', 'password', '');
    const email = new El('INPUT', 'email', 'ana@example.com');
    const shadowed = new El('INPUT', 'PASSWORD', 'otro');
    const host = new El('DIV');
    host.shadowRoot = new Root([shadowed]);
    const framed = new El('INPUT', 'password', 'tercero');
    const sameOrigin = new El('IFRAME', '', '', () => new Root([framed]));
    const crossOrigin = new El('IFRAME', '', '', () => {
      throw new Error('SecurityError: Blocked a frame from accessing a cross-origin frame.');
    });
    const document = new Root([typed, empty, email, host, sameOrigin, crossOrigin]);
    const said = new Function('document', 'Event', `return ${clearing.expression}`)(
      document,
      class {
        constructor(public type: string) {}
      },
    );

    expect(said).toBeUndefined();
    expect([typed, shadowed, framed].map((e) => [e.value, e.events])).toEqual([
      ['', ['input', 'change']],
      ['', ['input', 'change']],
      ['', ['input', 'change']],
    ]);
    expect([empty.events, email.value, email.events]).toEqual([[], 'ana@example.com', []]);
  });

  it('stop ends even when the page never answers an input', async () => {
    const { cdp, link, streamer } = await started();
    const send = cdp.send.bind(cdp);
    cdp.send = (method, params, sessionId) => (method === 'Input.insertText' ? new Promise(() => {}) : send(method, params, sessionId));
    link.emit('input', { kind: 'text', text: 'a' });
    await vi.advanceTimersByTimeAsync(0);

    let done = false;
    const stopping = streamer.stop().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await stopping;
    expect(cdp.calls.slice(-5).map((c) => c.method)).toEqual([
      'Runtime.evaluate',
      'Page.stopScreencast',
      'Emulation.clearDeviceMetricsOverride',
      'Emulation.setTouchEmulationEnabled',
      'Target.detachFromTarget',
    ]);
  });

  it('stop still detaches when one of its own calls never answers, and says which', async () => {
    const { cdp, streamer } = await started();
    const send = cdp.send.bind(cdp);
    cdp.send = (method, params, sessionId) => {
      if (method === 'Page.stopScreencast') {
        cdp.calls.push({ method, params, sessionId });
        return new Promise(() => {});
      }
      return send(method, params, sessionId);
    };
    const stopping = streamer.stop();
    const failed = expect(stopping).rejects.toThrow(/^Page\.stopScreencast: no answer within 2000 ms/);
    await vi.advanceTimersByTimeAsync(2_000);
    await failed;
    expect(cdp.calls.slice(-4).map((c) => c.method)).toEqual([
      'Page.stopScreencast',
      'Emulation.clearDeviceMetricsOverride',
      'Emulation.setTouchEmulationEnabled',
      'Target.detachFromTarget',
    ]);
  });

  it('stop lifts a press still held', async () => {
    const { cdp, link, streamer } = await started();
    link.emit('input', { kind: 'press', x: 50, y: 60 });
    await vi.advanceTimersByTimeAsync(100);
    await streamer.stop();
    expect(cdp.methods('Input.').map((c) => (c.params as { type: string }).type)).toEqual(['touchStart', 'touchEnd']);
  });
});
