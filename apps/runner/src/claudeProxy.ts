// The organisation's Claude subscription token, kept out of the agent's reach (docs/architecture.md, «Known gaps»;
// docs/plans/ongoing/wearables.md, phase 3). Claude Code is given a placeholder token of this run and
// `ANTHROPIC_BASE_URL` pointing here, on 127.0.0.1; root forwards each request to Anthropic's API as it came, with
// the placeholder swapped for the real token, and streams the answer back untouched (its rate-limit headers
// included, which Claude Code turns into its `rate_limit_event` lines). The agent can still use the subscription
// through it, as it could before, but it can no longer read the token and take it elsewhere.
//
// Only Anthropic's API is reached, whatever the request says, and only a request that carries this run's
// placeholder gets the token.
//
// An AI key gets the same for our own harness (src/harness): serveKeyProxy, to its maker's API and only to ask its
// model, since a key opens more than that (files, other people's batches, the account's settings).

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { AddressInfo } from 'node:net';

/** Where Claude Code's requests go once the token is swapped in. */
export const ANTHROPIC_API = 'https://api.anthropic.com';

/** An organisation's own AI key, for a run on our harness. */
export interface AiKey {
  provider: 'anthropic' | 'openai';
  key: string;
}

/** Where each maker's key goes, in which header, and the one path that asks its model. */
const MAKERS: Record<AiKey['provider'], { api: string; path: string; header(key: string): Record<string, string> }> = {
  anthropic: { api: ANTHROPIC_API, path: '/v1/messages', header: (key) => ({ 'x-api-key': key }) },
  openai: { api: 'https://api.openai.com', path: '/v1/responses', header: (key) => ({ authorization: `Bearer ${key}` }) },
};

/** A placeholder shaped like a subscription token, so Claude Code takes it as one and sends it as a bearer. */
export function placeholderToken(): string {
  return `sk-ant-oat01-ghostaff-${randomBytes(24).toString('hex')}`;
}

/** Headers that belong to one hop, never forwarded (RFC 9110 §7.6.1), and the ones the proxy sets itself. */
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'host', 'authorization', 'x-api-key']);

/** The request's headers as the API gets them: the same, with the API as the host. Never a key or a bearer the request brought. */
export function forwardHeaders(given: IncomingHttpHeaders, host: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(given)) if (v !== undefined && !HOP.has(k.toLowerCase())) out[k] = v;
  out.host = host;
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
export function serveClaudeProxy(token: string, onError: (e: unknown) => void, upstream = ANTHROPIC_API): Promise<ClaudeProxy> {
  return serve(upstream, { authorization: `Bearer ${token}` }, null, onError);
}

/** Serves the one path that asks the key's model, with the key in place of the placeholder, until closed. */
export function serveKeyProxy(ai: AiKey, onError: (e: unknown) => void, upstream = MAKERS[ai.provider].api): Promise<ClaudeProxy> {
  const maker = MAKERS[ai.provider];
  return serve(upstream, maker.header(ai.key), maker.path, onError);
}

/** `only`: the single path served, by POST and with the placeholder; null for all of them, as Claude Code needs. */
async function serve(upstream: string, credential: Record<string, string>, only: string | null, onError: (e: unknown) => void): Promise<ClaudeProxy> {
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
    if (only && (!ours || req.method !== 'POST' || req.url !== only)) {
      res.writeHead(403, { 'Content-Type': 'application/json' }).end('{"type":"error","error":{"type":"permission_error","message":"a run only asks its model"}}');
      return;
    }
    const headers = { ...forwardHeaders(req.headers, target.host), ...(ours ? credential : {}) };
    const out = request(
      { protocol: target.protocol, hostname: target.hostname, port: target.port || undefined, method: req.method, path: req.url ?? '/', headers },
      (answer) => {
        const back: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(answer.headers)) if (v !== undefined && !HOP.has(k.toLowerCase())) back[k] = v;
        res.writeHead(answer.statusCode ?? 502, back);
        // Broken off upstream, it breaks off here too: left open, the client would wait for the rest until its own time limit.
        answer.on('error', (e) => {
          onError(e);
          res.destroy();
        });
        answer.pipe(res);
      },
    );
    out.on('error', (e) => {
      onError(e);
      // Already answering: anything added would corrupt the body (it is gzip). Cut off, the client asks again.
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end('{"type":"error","error":{"type":"api_error","message":"the runner could not reach the AI"}}');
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
