import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { ControlMessage, FocusMessage, FrameMessage, PhoneToRunner, RunnerToPhone } from '@ghostaff/shared';
import { connectCdp } from '../src/cdp';
import { launchChromium } from '../src/chromium';
import type { RelayLink } from '../src/relay';
import { startStreamer } from '../src/streamer';

// Needs a real Chromium: skipped unless CHROMIUM_PATH points at one.
describe.skipIf(!process.env.CHROMIUM_PATH)('streaming a real tab', () => {
  it('a tap on a field and a text make its value what was sent; a password typed is emptied when it ends', async () => {
    const chromium = await launchChromium({ uid: process.getuid!(), gid: process.getgid!() }, () => {});
    const cdp = await connectCdp(chromium.cdpUrl);
    try {
      const page = `<meta name="viewport" content="width=device-width"><title>Entrar</title>
        <input id="name" style="position:absolute;left:20px;top:40px;width:200px;height:40px">
        <input id="pass" type="password" style="position:absolute;left:20px;top:100px;width:200px;height:40px">`;
      const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: `data:text/html,${encodeURIComponent(page)}` });
      expect((await cdp.pages())[0]!.id).toBe(targetId);
      await expect(cdp.send('No.suchMethod')).rejects.toThrow(/^No\.suchMethod: /);

      const link = new LoopbackLink();
      const streamer = await startStreamer(cdp, link);
      link.emit('hello', { width: 390, height: 844, dpr: 3 });
      const frame = (await link.next('frame')) as FrameMessage;
      expect(frame).toMatchObject({ seq: 1, width: 390, height: 844 });
      // Two pixels of the frame per CSS pixel: the screencast's own frames have one, and look blurred on a phone.
      expect(jpegSize(frame.jpeg)).toEqual({ width: 780, height: 1688 });

      link.emit('input', { kind: 'tap', x: 100, y: 60 });
      expect((await link.next('focus')) as FocusMessage).toEqual({ editable: true, password: false });
      link.emit('input', { kind: 'text', text: 'Hola, ñandú' });
      link.emit('input', { kind: 'key', key: 'Backspace' });
      await link.next('focus');

      const session = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
      const value = await cdp.send<{ result: { value: string } }>(
        'Runtime.evaluate',
        { expression: 'document.getElementById("name").value', returnByValue: true },
        session.sessionId,
      );
      expect(value.result.value).toBe('Hola, ñand');
      expect(await streamer.page()).toEqual({ url: expect.stringMatching(/^data:text\/html,/), title: 'Entrar' });
      expect(streamer.lastInputAt()).not.toBeNull();

      link.emit('input', { kind: 'tap', x: 100, y: 120 });
      expect((await link.next('focus')) as FocusMessage).toEqual({ editable: true, password: true });
      link.emit('input', { kind: 'text', text: 'contraseña' });
      link.emit('input', { kind: 'key', key: 'Tab' });
      await link.next('focus');
      const values = () =>
        cdp.send<{ result: { value: string[] } }>(
          'Runtime.evaluate',
          { expression: '[document.getElementById("name").value, document.getElementById("pass").value]', returnByValue: true },
          session.sessionId,
        );
      expect((await values()).result.value).toEqual(['Hola, ñand', 'contraseña']);
      await streamer.stop();
      expect((await values()).result.value).toEqual(['Hola, ñand', '']);
    } finally {
      await cdp.close();
      await chromium.close();
    }
  }, 30_000);

  it('scrolls and drags under the finger, and keeps the field in sight when the keyboard takes its room', async () => {
    const page = `<meta name="viewport" content="width=device-width"><body style="margin:0;height:4000px">
      <div id="slider" style="position:absolute;left:20px;top:20px;width:50px;height:50px;touch-action:none"></div>
      <input id="field" style="position:absolute;left:20px;top:600px;width:200px;height:40px">
      <script>window.dragged = 0; slider.onpointermove = (e) => (dragged = e.clientX);</script>`;
    const chromium = await launchChromium({ uid: process.getuid!(), gid: process.getgid!() }, () => {});
    const cdp = await connectCdp(chromium.cdpUrl);
    const errors: unknown[] = [];
    try {
      const [tab] = await cdp.pages();
      const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: tab!.id, flatten: true });
      await cdp.send('Page.navigate', { url: `data:text/html,${encodeURIComponent(page)}` }, sessionId);
      const read = async (expression: string) => (await cdp.send<{ result: { value: number } }>('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result.value;
      await expect.poll(() => read('window.dragged')).toBe(0);
      const link = new LoopbackLink();
      const streamer = await startStreamer(cdp, link, { onError: (what, e) => errors.push([what, e]) });
      link.emit('hello', { width: 390, height: 700, dpr: 3 });
      await link.until(() => true);

      link.emit('input', { kind: 'down', x: 40, y: 40 });
      for (const x of [80, 140, 220]) link.emit('input', { kind: 'move', x, y: 40 });
      await expect.poll(() => read('dragged')).toBe(220);
      link.emit('input', { kind: 'up' });

      link.emit('input', { kind: 'tap', x: 100, y: 620 });
      await expect.poll(() => read('Number(document.activeElement === field)')).toBe(1);
      link.emit('hello', { width: 390, height: 380, dpr: 3 });
      await expect.poll(() => read('Number(innerHeight === 380 && field.getBoundingClientRect().bottom <= 380)')).toBe(1);

      const before = await read('scrollY');
      link.emit('input', { kind: 'down', x: 300, y: 300 });
      for (const y of [260, 200, 140]) link.emit('input', { kind: 'move', x: 300, y });
      // The finger is still down.
      await expect.poll(() => read('scrollY')).toBeGreaterThan(before + 60);
      link.emit('input', { kind: 'up' });
      await streamer.stop();
      expect(errors).toEqual([]);
    } finally {
      await cdp.close();
      await chromium.close();
    }
  }, 30_000);

  it('a touch lands where the finger was while the page repaints and its screenshots are taken', async () => {
    const page = `<meta name="viewport" content="width=device-width"><p id="clock"></p>
      <script>window.at = []; onpointerdown = onpointerup = (e) => at.push(e.clientX); (function tick() { clock.textContent = Math.random(); requestAnimationFrame(tick); })();</script>`;
    const chromium = await launchChromium({ uid: process.getuid!(), gid: process.getgid!() }, () => {});
    const cdp = await connectCdp(chromium.cdpUrl);
    try {
      const [tab] = await cdp.pages();
      const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: tab!.id, flatten: true });
      await cdp.send('Page.navigate', { url: `data:text/html,${encodeURIComponent(page)}` }, sessionId);
      const link = new LoopbackLink();
      const streamer = await startStreamer(cdp, link);
      link.emit('hello', { width: 390, height: 700, dpr: 3 });
      await link.until(() => true);
      // Each frame seen asks for the next: screenshots never stop while the finger taps.
      let going = true;
      const frames = (async () => {
        while (going) await link.until(() => true);
      })();
      const taps = 60;
      for (let i = 0; i < taps; i++) {
        link.emit('input', { kind: 'tap', x: 300, y: 400 });
        await new Promise((resolve) => setTimeout(resolve, 37));
      }
      const at = async () => (await cdp.send<{ result: { value: number[] } }>('Runtime.evaluate', { expression: 'window.at', returnByValue: true }, sessionId)).result.value;
      await expect.poll(async () => (await at()).length, { timeout: 5_000 }).toBe(2 * taps);
      expect((await at()).filter((x) => x !== 300)).toEqual([]);
      going = false;
      await frames;
      await streamer.stop();
    } finally {
      await cdp.close();
      await chromium.close();
    }
  }, 30_000);

  it('opens a pasted link of the site, with the cookies of the sign-in under way, and refuses one of another', async () => {
    const chromium = await launchChromium({ uid: process.getuid!(), gid: process.getgid!() }, () => {});
    const cdp = await connectCdp(chromium.cdpUrl);
    try {
      const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
      // The portal's site, answered here: nothing goes out.
      cdp.on('Fetch.requestPaused', ({ requestId, request }: { requestId: string; request: { url: string } }, from) => {
        // Only the sign-in page sets the cookie.
        const page = request.url.endsWith('/login') ? `<title>Entrar</title><script>document.cookie = 'sesion=1; domain=portal.test'</script>` : '<title>Confirmado</title>';
        const body = Buffer.from(page).toString('base64');
        void cdp.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body }, from);
      });
      await cdp.send('Fetch.enable', {}, sessionId);
      await cdp.send('Page.navigate', { url: 'https://jobs.portal.test/login' }, sessionId);

      const link = new LoopbackLink();
      const errors: unknown[] = [];
      const streamer = await startStreamer(cdp, link, { onError: (what, e) => errors.push([what, e]) });
      link.emit('hello', { width: 390, height: 700, dpr: 3 });
      await link.next('frame');

      link.emit('input', { kind: 'open', url: 'https://otra.test/' });
      expect(await link.next('link')).toEqual({ opened: false });
      expect((await streamer.page()).url).toBe('https://jobs.portal.test/login');

      const focus = link.next('focus');
      link.emit('input', { kind: 'open', url: 'https://mail.portal.test/confirm?t=1' });
      expect(await link.next('link')).toEqual({ opened: true });
      await focus;
      expect((await streamer.page()).url).toBe('https://mail.portal.test/confirm?t=1');
      const { result } = await cdp.send<{ result: { value: string } }>('Runtime.evaluate', { expression: 'document.cookie', returnByValue: true }, sessionId);
      expect(result.value).toBe('sesion=1');
      await streamer.stop();
      expect(errors).toEqual([]);
    } finally {
      await cdp.close();
      await chromium.close();
    }
  }, 30_000);

  it('follows a window the page opens and closes, and sets a <select> and a date the page hears change', async () => {
    const at = (top: number) => `style="position:absolute;left:20px;top:${top}px;width:200px;height:40px"`;
    const head = '<meta name="viewport" content="width=device-width">';
    const pages: Record<string, string> = {
      '/': `${head}<title>Portal</title><button ${at(20)} onclick="window.open('/entrar', 'g', 'width=500,height=600')">Entrar con Google</button>
        <label>País <select id="pais" ${at(80)}><option>España<optgroup label="América"><option value="ar">Argentina<option disabled>Otro</optgroup></select></label>
        <input id="fecha" type="date" aria-label="Nacimiento" ${at(140)}>
        <script>window.heard = []; for (const id of ['pais', 'fecha']) document.getElementById(id).addEventListener('change', (e) => heard.push(e.target.value));</script>`,
      '/entrar': `${head}<title>Google</title><button ${at(20)} onclick="opener.heard.push('dentro'); window.close()">Continuar</button>`,
    };
    const server = createServer((req, res) => res.setHeader('Content-Type', 'text/html; charset=utf-8').end(pages[req.url ?? ''] ?? ''));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const chromium = await launchChromium({ uid: process.getuid!(), gid: process.getgid!() }, () => {});
    const cdp = await connectCdp(chromium.cdpUrl);
    const errors: unknown[] = [];
    try {
      // The tab Chromium starts with, navigated: one created with an address as it starts may stay blank.
      const [tab] = await cdp.pages();
      const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: tab!.id, flatten: true });
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` }, sessionId);
      const heard = async () =>
        (await cdp.send<{ result: { value: string[] } }>('Runtime.evaluate', { expression: 'window.heard', returnByValue: true }, sessionId)).result.value;
      await expect.poll(heard).toEqual([]);

      const link = new LoopbackLink();
      const streamer = await startStreamer(cdp, link, { onError: (what, e) => errors.push([what, e]) });
      const seen = (popup: boolean) => link.until((f) => Boolean(f.popup) === popup);
      link.emit('hello', { width: 390, height: 700, dpr: 3 });
      await seen(false);

      link.emit('input', { kind: 'tap', x: 100, y: 40 });
      const popup = await seen(true);
      expect(jpegSize(popup.jpeg)).toEqual({ width: 780, height: 1400 });
      await expect.poll(async () => (await streamer.page()).title).toBe('Google');
      link.emit('input', { kind: 'tap', x: 100, y: 40 });
      await seen(false);
      expect((await streamer.page()).title).toBe('Portal');
      expect(await heard()).toEqual(['dentro']);

      link.emit('input', { kind: 'tap', x: 100, y: 100 });
      const country = (await link.next('control')) as ControlMessage;
      expect(country).toEqual({
        id: 1,
        kind: 'select',
        label: 'País',
        multiple: false,
        options: [
          { index: 0, label: 'España', group: null, selected: true, disabled: false },
          { index: 1, label: 'Argentina', group: 'América', selected: false, disabled: false },
          { index: 2, label: 'Otro', group: 'América', selected: false, disabled: true },
        ],
      });
      link.emit('input', { kind: 'choose', control: 1, options: [1] });
      await expect.poll(heard).toEqual(['dentro', 'ar']);

      link.emit('input', { kind: 'tap', x: 100, y: 160 });
      expect(await link.next('control')).toEqual({ id: 2, kind: 'date', label: 'Nacimiento', field: 'date', value: '' });
      link.emit('input', { kind: 'fill', control: 2, value: '1990-05-17' });
      await expect.poll(heard).toEqual(['dentro', 'ar', '1990-05-17']);
      await streamer.stop();
      expect(errors).toEqual([]);
    } finally {
      await cdp.close();
      await chromium.close();
      server.close();
    }
  }, 30_000);
});

/** A JPEG's size in pixels, from its start-of-frame marker. */
function jpegSize(base64: string): { width: number; height: number } {
  const bytes = Buffer.from(base64, 'base64');
  for (let at = 2; at < bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
    const marker = bytes[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xc2) return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
  }
  throw new Error('not a JPEG');
}

/** A RelayLink whose phone is the test: it emits the phone's events and awaits the runner's. */
class LoopbackLink implements RelayLink {
  private handlers = new Map<string, Array<(payload: any) => void>>();
  private waiting = new Map<string, Array<(payload: unknown) => void>>();

  async send<E extends keyof RunnerToPhone>(event: E, payload: RunnerToPhone[E]): Promise<void> {
    const waiter = this.waiting.get(event)?.shift();
    waiter?.(payload);
  }

  on<E extends keyof PhoneToRunner>(event: E, cb: (payload: PhoneToRunner[E]) => void): void {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]);
  }

  async close(): Promise<void> {}

  emit<E extends keyof PhoneToRunner>(event: E, payload: PhoneToRunner[E]) {
    for (const cb of this.handlers.get(event) ?? []) cb(payload);
  }

  /** The next frame that is as asked; every one is acknowledged, as the phone does. */
  async until(asked: (frame: FrameMessage) => boolean): Promise<FrameMessage> {
    for (;;) {
      const frame = (await this.next('frame')) as FrameMessage;
      this.emit('seen', { seq: frame.seq });
      if (asked(frame)) return frame;
    }
  }

  next(event: keyof RunnerToPhone): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${event} in time`)), 10_000);
      this.waiting.set(event, [
        ...(this.waiting.get(event) ?? []),
        (payload) => {
          clearTimeout(timer);
          resolve(payload);
        },
      ]);
    });
  }
}
