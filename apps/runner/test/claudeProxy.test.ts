import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { constants, createGzip } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { carriesPlaceholder, forwardHeaders, placeholderToken, serveClaudeProxy, serveKeyProxy } from '../src/claudeProxy';

const TOKEN = 'sk-ant-oat01-the-real-subscription-token';

/** Anthropic's API as the proxy reaches it: what it was sent, and a streamed answer with rate-limit headers. */
async function upstream() {
  const got: Array<{ method?: string; url?: string; headers: IncomingHttpHeaders; body: string }> = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      got.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.headers.authorization !== `Bearer ${TOKEN}` && req.method !== 'HEAD') {
        res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"type":"error"}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'anthropic-ratelimit-unified-status': 'allowed' });
      res.write('event: message_start\ndata: {}\n\n');
      res.end('event: message_stop\ndata: {}\n\n');
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, got, close: () => server.close() };
}

describe('the proxy that holds the Claude token (claudeProxy.ts)', () => {
  it('forwards a request with the placeholder to Anthropic with the real token, and streams the answer back', async () => {
    const api = await upstream();
    const proxy = await serveClaudeProxy(TOKEN, () => {}, api.url);
    try {
      expect(proxy.placeholder).not.toContain(TOKEN);
      const res = await fetch(`${proxy.url}/v1/messages?beta=true`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${proxy.placeholder}`, 'anthropic-beta': 'oauth-2025-04-20', 'Content-Type': 'application/json' },
        body: '{"model":"claude-opus-5-5","stream":true}',
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('anthropic-ratelimit-unified-status')).toBe('allowed');
      expect(await res.text()).toBe('event: message_start\ndata: {}\n\nevent: message_stop\ndata: {}\n\n');
      expect(api.got).toHaveLength(1);
      expect(api.got[0]).toMatchObject({ method: 'POST', url: '/v1/messages?beta=true', body: '{"model":"claude-opus-5-5","stream":true}' });
      expect(api.got[0]!.headers).toMatchObject({ authorization: `Bearer ${TOKEN}`, 'anthropic-beta': 'oauth-2025-04-20', host: new URL(api.url).host });
    } finally {
      proxy.close();
      api.close();
    }
  });

  it('refuses another bearer or an API key without reaching Anthropic, and lets Claude Code’s HEAD /api/hello through without a token', async () => {
    const api = await upstream();
    const proxy = await serveClaudeProxy(TOKEN, () => {}, api.url);
    try {
      expect((await fetch(`${proxy.url}/v1/messages`, { method: 'POST', headers: { Authorization: 'Bearer sk-ant-oat01-someone-else' }, body: '{}' })).status).toBe(401);
      expect((await fetch(`${proxy.url}/v1/messages`, { method: 'POST', headers: { 'x-api-key': 'sk-ant-api-x' }, body: '{}' })).status).toBe(401);
      expect(api.got).toHaveLength(0);
      expect((await fetch(`${proxy.url}/api/hello`, { method: 'HEAD' })).status).toBe(200);
      expect(api.got[0]!.headers.authorization).toBeUndefined();
    } finally {
      proxy.close();
      api.close();
    }
  });

  it('breaks off when Anthropic does, instead of leaving the answer open', async () => {
    const api = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: {}\n\n', () => setTimeout(() => res.destroy(), 50));
    });
    await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
    const errors: unknown[] = [];
    const proxy = await serveClaudeProxy(TOKEN, (e) => errors.push(e), `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
    try {
      const res = await fetch(`${proxy.url}/v1/messages`, { method: 'POST', headers: { Authorization: `Bearer ${proxy.placeholder}` }, body: '{}' });
      await expect(res.text()).rejects.toThrow();
      expect(errors).toHaveLength(1);
    } finally {
      proxy.close();
      api.close();
    }
  });

  it('adds nothing of its own to an answer whose connection was reset halfway', async () => {
    const api = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Content-Encoding': 'gzip' });
      const gz = createGzip();
      gz.pipe(res);
      gz.write('event: message_start\ndata: {}\n\n');
      // A reset, not a clean close: only a reset reaches the request's own error handler.
      gz.flush(constants.Z_SYNC_FLUSH, () => setTimeout(() => res.socket!.resetAndDestroy(), 50));
    });
    await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
    const proxy = await serveClaudeProxy(TOKEN, () => {}, `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
    try {
      const res = await fetch(`${proxy.url}/v1/messages`, { method: 'POST', headers: { Authorization: `Bearer ${proxy.placeholder}` }, body: '{}' });
      const e = await res.text().then(() => null, (x: Error) => x);
      expect((e?.cause as { code?: string } | undefined)?.code).toBe('UND_ERR_SOCKET'); // cut off, not corrupt gzip (Z_DATA_ERROR)
    } finally {
      proxy.close();
      api.close();
    }
  });

  it('says Anthropic could not be reached as an API error, and tells root why', async () => {
    const errors: unknown[] = [];
    const proxy = await serveClaudeProxy(TOKEN, (e) => errors.push(e), 'http://127.0.0.1:9');
    try {
      const res = await fetch(`${proxy.url}/v1/messages`, { method: 'POST', headers: { Authorization: `Bearer ${proxy.placeholder}` }, body: '{}' });
      expect(res.status).toBe(502);
      expect(await res.json()).toMatchObject({ type: 'error', error: { type: 'api_error' } });
      expect(errors).toHaveLength(1);
    } finally {
      proxy.close();
    }
  });

  it('forwards no hop header, no key and no bearer of the request’s own', () => {
    const out = forwardHeaders({ authorization: 'Bearer x', 'x-api-key': 'k', connection: 'keep-alive', host: '127.0.0.1:1', 'anthropic-version': '2023-06-01' }, 'api.anthropic.com');
    expect(out).toEqual({ 'anthropic-version': '2023-06-01', host: 'api.anthropic.com' });
  });

  it('a placeholder is new each time and shaped like a subscription token; only its exact bearer matches', () => {
    const p = placeholderToken();
    expect(p).toMatch(/^sk-ant-oat01-ghostaff-[0-9a-f]{48}$/);
    expect(placeholderToken()).not.toBe(p);
    expect(carriesPlaceholder(`Bearer ${p}`, p)).toBe(true);
    expect(carriesPlaceholder(`Bearer ${p}x`, p)).toBe(false);
    expect(carriesPlaceholder(undefined, p)).toBe(false);
  });
});

describe('the proxy that holds an organisation’s AI key, for our own harness', () => {
  it.each([
    ['anthropic', '/v1/messages', 'x-api-key', 'sk-the-real-key'],
    ['openai', '/v1/responses', 'authorization', 'Bearer sk-the-real-key'],
  ] as const)('puts the %s key where its maker reads it, only to ask its model', async (provider, path, header, value) => {
    const got: Array<{ url?: string; headers: IncomingHttpHeaders }> = [];
    const api = createServer((req, res) => {
      got.push({ url: req.url, headers: req.headers });
      res.end('ok');
    });
    await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
    const proxy = await serveKeyProxy({ provider, key: 'sk-the-real-key' }, () => {}, `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
    const ask = async (url: string, method = 'POST', bearer: string | null = proxy.placeholder) =>
      (await fetch(`${proxy.url}${url}`, { method, headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} })).status;
    try {
      expect(await ask(path)).toBe(200);
      expect(got[0]!.headers[header]).toBe(value);
      expect(JSON.stringify(got[0]!.headers)).not.toContain(proxy.placeholder);
      expect(await ask('/v1/files')).toBe(403);
      expect(await ask(`${path}/../files`)).toBe(403);
      expect(await ask(path, 'GET')).toBe(403);
      expect(await ask(path, 'POST', null)).toBe(403);
      expect(await ask(path, 'POST', 'other')).toBe(401);
      expect(got).toHaveLength(1);
    } finally {
      proxy.close();
      api.close();
    }
  });
});
