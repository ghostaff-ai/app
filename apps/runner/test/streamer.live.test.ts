import { describe, expect, it } from 'vitest';
import type { FocusMessage, FrameMessage, PhoneToRunner, RunnerToPhone } from '@ghostaff/shared';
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
