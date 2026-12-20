// The root-side desk of a browser hand-off: the one place that knows whether the person holds the agent's browser
// tab. `ghostaff-gate` (browserGate.mjs, run by Claude Code as `agente`) asks it before every browser call:
// `POST /begin` → `200 { ticket }`, or `409` while the person has the tab; `POST /end { ticket }` when the call is
// answered. The hand-off (Task 9) calls `hold()` to take the tab and `release()` to give it back.

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isLoopbackHost } from './lib';

export interface HandoffDesk {
  /** Serve the gate's two calls on 127.0.0.1; its url goes to the gate as GHOSTAFF_GATE. */
  serveGate(): Promise<{ url: string; close(): void }>;
  /** Held from now: new calls are refused. Resolves when the calls in flight have ended, or after `maxWaitMs`. */
  hold(maxWaitMs: number): Promise<void>;
  release(): void;
  held(): boolean;
}

export function createDesk(): HandoffDesk {
  let isHeld = false;
  const inFlight = new Set<string>();
  let drained: (() => void) | null = null;

  const settle = () => {
    if (inFlight.size === 0) drained?.();
  };

  return {
    held: () => isHeld,
    release() {
      isHeld = false;
    },
    hold(maxWaitMs) {
      isHeld = true;
      if (inFlight.size === 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          drained = null;
          resolve();
        };
        const timer = setTimeout(done, maxWaitMs);
        drained = done;
      });
    },
    async serveGate() {
      const server = createServer((req, res) => {
        if (!isLoopbackHost(req.headers.host, (server.address() as AddressInfo).port)) return void res.writeHead(421).end();
        const json = (status: number, body: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
        if (req.method !== 'POST') return void json(405, { error: 'method' });
        if (req.url !== '/begin' && req.url !== '/end') return void json(404, { error: 'not_found' });
        let raw = '';
        req.on('data', (d) => {
          raw += d;
          if (raw.length > 4096) req.destroy();
        });
        req.on('end', () => {
          if (req.url === '/begin') {
            if (isHeld) return json(409, { error: 'held' });
            const ticket = randomUUID();
            inFlight.add(ticket);
            return json(200, { ticket });
          }
          let ticket: unknown;
          try {
            ticket = (JSON.parse(raw || '{}') as { ticket?: unknown }).ticket;
          } catch {
            return json(400, { error: 'bad_request' });
          }
          if (typeof ticket === 'string' && inFlight.delete(ticket)) settle();
          json(200, {});
        });
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
    },
  };
}
