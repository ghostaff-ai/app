// The organisation's Claude subscription token, kept out of the agent's reach (docs/architecture.md, «Known gaps»;
// docs/plans/ongoing/wearables.md, phase 3). Claude Code is given a placeholder token of this run and
// `ANTHROPIC_BASE_URL` pointing here, on 127.0.0.1; root forwards each request to Anthropic's API as it came, with
// the placeholder swapped for the real token, and streams the answer back untouched (its rate-limit headers
// included, which Claude Code turns into its `rate_limit_event` lines). The agent can still use the subscription
// through it, as it could before, but it can no longer read the token and take it elsewhere.
//
// Only Anthropic's API is reached, whatever the request says, and only a request that carries this run's
// placeholder gets the token.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { AddressInfo } from 'node:net';

/** Where Claude Code's requests go once the token is swapped in. */
export const ANTHROPIC_API = 'https://api.anthropic.com';

/** A placeholder shaped like a subscription token, so Claude Code takes it as one and sends it as a bearer. */
export function placeholderToken(): string {
  return `sk-ant-oat01-ghostaff-${randomBytes(24).toString('hex')}`;
}

/** Headers that belong to one hop, never forwarded (RFC 9110 §7.6.1), and the ones the proxy sets itself. */
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'host', 'authorization', 'x-api-key']);

/**
 * The request's headers as Anthropic gets them: the same, with Anthropic as the host and, when `token` is given,
 * the real token as the bearer. Never a key or a bearer the request brought.
 */
export function forwardHeaders(given: IncomingHttpHeaders, token: string | null, host: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(given)) if (v !== undefined && !HOP.has(k.toLowerCase())) out[k] = v;
  out.host = host;
  if (token) out.authorization = `Bearer ${token}`;
  return out;
}

/** Whether `header` is `Bearer <placeholder>`, compared in constant time. */
export function carriesPlaceholder(header: string | undefined, placeholder: string): boolean {
  const given = Buffer.from(header ?? '');
  const expected = Buffer.from(`Bearer ${placeholder}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export interface ClaudeProxy {
  /** `http://127.0.0.1:<port>`: Claude Code's ANTHROPIC_BASE_URL. */
  url: string;
  /** What Claude Code gets as CLAUDE_CODE_OAUTH_TOKEN. */
  placeholder: string;
  close(): void;
}

/** Serves Anthropic's API with `token` in place of the placeholder, until closed. `upstream` is for tests. */
export async function serveClaudeProxy(token: string, onError: (e: unknown) => void, upstream = ANTHROPIC_API): Promise<ClaudeProxy> {
  const placeholder = placeholderToken();
  const target = new URL(upstream);
  const request = target.protocol === 'https:' ? httpsRequest : httpRequest;
  const server = createServer((req, res) => {
    const ours = carriesPlaceholder(req.headers.authorization, placeholder);
    // Claude Code's HEAD /api/hello carries no credential and goes as it is; one that is not this run's is refused.
    if (!ours && (req.headers.authorization !== undefined || req.headers['x-api-key'] !== undefined)) {
      res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"type":"error","error":{"type":"authentication_error","message":"not this run"}}');
      return;
    }
    const headers = forwardHeaders(req.headers, ours ? token : null, target.host);
    const out = request(
      { protocol: target.protocol, hostname: target.hostname, port: target.port || undefined, method: req.method, path: req.url ?? '/', headers },
      (answer) => {
        const back: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(answer.headers)) if (v !== undefined && !HOP.has(k.toLowerCase())) back[k] = v;
        res.writeHead(answer.statusCode ?? 502, back);
        answer.pipe(res);
      },
    );
    out.on('error', (e) => {
      onError(e);
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end('{"type":"error","error":{"type":"api_error","message":"the runner could not reach Anthropic"}}');
    });
    req.pipe(out);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    placeholder,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
