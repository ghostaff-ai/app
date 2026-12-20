import { request } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createDesk } from '../src/handoffDesk';

const open: Array<{ close(): void }> = [];
afterEach(() => open.splice(0).forEach((s) => s.close()));

async function setup() {
  const desk = createDesk();
  const gate = await desk.serveGate();
  open.push(gate);
  const post = (path: string, body: unknown = {}) => fetch(`${gate.url}${path}`, { method: 'POST', body: JSON.stringify(body) });
  return { desk, gate, post };
}

describe('the hand-off desk', () => {
  it('lets a call begin while the tab is the agent’s, and end', async () => {
    const { desk, post } = await setup();
    const r = await post('/begin');
    expect(r.status).toBe(200);
    const { ticket } = (await r.json()) as { ticket: string };
    expect(ticket).toBeTruthy();
    expect((await post('/end', { ticket })).status).toBe(200);
    expect(desk.held()).toBe(false);
  });

  it('refuses a call once held, and lets it begin again after release', async () => {
    const { desk, post } = await setup();
    await desk.hold(0);
    expect(desk.held()).toBe(true);
    expect((await post('/begin')).status).toBe(409);
    desk.release();
    expect(desk.held()).toBe(false);
    expect((await post('/begin')).status).toBe(200);
  });

  it('hold waits for a call in flight', async () => {
    const { desk, post } = await setup();
    const { ticket } = (await (await post('/begin')).json()) as { ticket: string };
    let done = false;
    const held = desk.hold(5_000).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 50));
    expect(done).toBe(false);
    expect(desk.held()).toBe(true);
    await post('/end', { ticket });
    await held;
    expect(done).toBe(true);
  });

  it('hold gives up waiting after maxWaitMs', async () => {
    const { desk, post } = await setup();
    await post('/begin');
    const t0 = Date.now();
    await desk.hold(80);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(70);
    expect(desk.held()).toBe(true);
  });

  it('a second hold joins the first, and release settles it at once', async () => {
    const { desk, post } = await setup();
    await post('/begin');
    const first = desk.hold(60_000);
    const second = desk.hold(60_000);
    expect(second).toBe(first);
    const t0 = Date.now();
    desk.release();
    await Promise.all([first, second]);
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(desk.held()).toBe(false);
  });

  it('an /end with an unknown ticket changes nothing', async () => {
    const { desk, post } = await setup();
    await post('/begin');
    expect((await post('/end', { ticket: 'nope' })).status).toBe(200);
    let done = false;
    const held = desk.hold(5_000).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 50));
    expect(done).toBe(false); // the real call is still in flight
    desk.release();
    void held;
  });

  it('answers only on loopback and only POST', async () => {
    const { gate } = await setup();
    expect((await fetch(`${gate.url}/begin`)).status).toBe(405);
    expect((await fetch(`${gate.url}/nowhere`, { method: 'POST' })).status).toBe(404);
    const port = Number(new URL(gate.url).port);
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/begin', headers: { Host: `evil.example:${port}` } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject).end();
    });
    expect(status).toBe(421);
  });
});
