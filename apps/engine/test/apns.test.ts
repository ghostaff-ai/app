import { generateKeyPairSync, verify } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { connect } from 'node:http2';
import { describe, expect, it } from 'vitest';
import { apnsTransport, http2Request, parseApnsSecret, type ApnsRequest } from '../src/push/apns';
import { byPlatform, type Device, type Push, type PushTransport } from '../src/push/transport';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const creds = {
  teamId: 'ABCDE12345',
  keyId: 'KEY1234567',
  privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};

const device: Device = { token: 'tok-1', platform: 'ios', apnsEnvironment: 'production', bundleId: 'app.ghostaff', clears: true };
const push: Push = { title: 'Ana', body: 'Tienes una decisión', data: { thread: 't1' }, collapseId: null };

type Call = { host: string; path: string; headers: Record<string, string>; body: string };

function fakeRequest(answer: { status: number; body?: string } = { status: 200 }) {
  const calls: Call[] = [];
  const request: ApnsRequest = async (host, path, headers, body) => {
    calls.push({ host, path, headers, body });
    return { status: answer.status, body: answer.body ?? '' };
  };
  return { request, calls };
}

const bearer = (c: Call) => (c.headers.authorization ?? '').replace('bearer ', '');
const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

describe('APNs provider token', () => {
  it('is an ES256 JWT with kid and iss/iat that verifies with the public key', async () => {
    const { request, calls } = fakeRequest();
    const now = new Date('2026-01-01T00:00:00Z');
    await apnsTransport(creds, { request, now: () => now }).send(device, push);
    const [h, c, s] = bearer(calls[0]!).split('.') as [string, string, string];
    expect(decode(h)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(decode(c)).toEqual({ iss: 'ABCDE12345', iat: Math.floor(now.getTime() / 1000) });
    const ok = verify(
      'sha256',
      Buffer.from(`${h}.${c}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(s, 'base64url'),
    );
    expect(ok).toBe(true);
  });

  it('is reused within 50 minutes and remade after', async () => {
    const { request, calls } = fakeRequest();
    let now = new Date('2026-01-01T00:00:00Z');
    const t = apnsTransport(creds, { request, now: () => now });
    await t.send(device, push);
    now = new Date(now.getTime() + 49 * 60_000);
    await t.send(device, push);
    now = new Date(now.getTime() + 2 * 60_000);
    await t.send(device, push);
    expect(bearer(calls[1]!)).toBe(bearer(calls[0]!));
    expect(bearer(calls[2]!)).not.toBe(bearer(calls[0]!));
  });
});

describe('APNs request', () => {
  it('a silent one goes as Apple asks: background, priority 5, and nothing to show', async () => {
    const { request, calls } = fakeRequest();
    await apnsTransport(creds, { request }).send(device, { title: '', body: '', data: { kind: 'clear', thread: 't1' }, collapseId: 't1', silent: true });
    expect(calls[0]!.headers).toMatchObject({ 'apns-push-type': 'background', 'apns-priority': '5' });
    expect(calls[0]!.headers).not.toHaveProperty('apns-collapse-id');
    expect(JSON.parse(calls[0]!.body)).toEqual({ aps: { 'content-available': 1 }, kind: 'clear', thread: 't1' });
  });

  it('goes to the production host with the push headers and no collapse id by default', async () => {
    const { request, calls } = fakeRequest();
    await apnsTransport(creds, { request }).send(device, push);
    const call = calls[0]!;
    expect(call.host).toBe('api.push.apple.com');
    expect(call.path).toBe('/3/device/tok-1');
    expect(call.headers).toMatchObject({ 'apns-topic': 'app.ghostaff', 'apns-push-type': 'alert', 'apns-priority': '10' });
    expect(call.headers).not.toHaveProperty('apns-collapse-id');
    expect(JSON.parse(call.body)).toEqual({
      aps: { alert: { title: 'Ana', body: 'Tienes una decisión' }, sound: 'default' },
      thread: 't1',
    });
  });

  it('uses the sandbox host for a sandbox device and sends the collapse id when set', async () => {
    const { request, calls } = fakeRequest();
    await apnsTransport(creds, { request }).send(
      { ...device, apnsEnvironment: 'sandbox' },
      { ...push, collapseId: 'c1' },
    );
    expect(calls[0]!.host).toBe('api.sandbox.push.apple.com');
    expect(calls[0]!.headers['apns-collapse-id']).toBe('c1');
  });

  it('escapes the token in the path, so a malformed one stays one path segment', async () => {
    const { request, calls } = fakeRequest();
    await apnsTransport(creds, { request }).send({ ...device, token: 'ab/../cd?x' }, push);
    expect(calls[0]!.path).toBe('/3/device/ab%2F..%2Fcd%3Fx');
  });
});

describe('APNs outcomes', () => {
  const outcome = async (status: number, body?: string) =>
    apnsTransport(creds, { request: fakeRequest({ status, body }).request }).send(device, push);

  it('maps the status to a verdict', async () => {
    expect(await outcome(200)).toBe('delivered');
    expect(await outcome(410, '{"reason":"Unregistered"}')).toBe('dead');
    expect(await outcome(400, '{"reason":"BadDeviceToken"}')).toBe('dead');
    expect(await outcome(400, '{"reason":"DeviceTokenNotForTopic"}')).toBe('dead');
    expect(await outcome(400, '{"reason":"BadPriority"}')).toBe('retry');
    expect(await outcome(429)).toBe('retry');
    expect(await outcome(503)).toBe('retry');
  });

  it('retries on a network error', async () => {
    const request: ApnsRequest = async () => {
      throw new Error('ECONNRESET');
    };
    expect(await apnsTransport(creds, { request }).send(device, push)).toBe('retry');
  });
});

describe('parseApnsSecret', () => {
  const good = { teamId: 'ABCDE12345', keyId: 'K1', privateKey: '-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----' };

  it('accepts a complete secret', () => {
    expect(parseApnsSecret(JSON.stringify(good))).toEqual(good);
  });

  it('rejects missing or malformed fields and non-JSON', () => {
    for (const key of Object.keys(good)) {
      expect(parseApnsSecret(JSON.stringify({ ...good, [key]: undefined }))).toBeNull();
    }
    expect(parseApnsSecret(JSON.stringify({ ...good, teamId: 'short' }))).toBeNull();
    expect(parseApnsSecret(JSON.stringify({ ...good, privateKey: 'nope' }))).toBeNull();
    expect(parseApnsSecret('not json')).toBeNull();
  });
});

describe('byPlatform', () => {
  const stub = (outcome: 'delivered' | 'dead'): PushTransport => ({ send: async () => outcome });

  it('routes by platform and retries when that platform has no transport', async () => {
    const t = byPlatform(stub('delivered'), null);
    expect(await t.send(device, push)).toBe('delivered');
    expect(await t.send({ ...device, platform: 'android' }, push)).toBe('retry');
    expect(await byPlatform(null, stub('dead')).send({ ...device, platform: 'android' }, push)).toBe('dead');
  });
});

describe('default HTTP/2 request', () => {
  /** A session whose stream we drive by hand. */
  function fakeOpen() {
    const session = Object.assign(new EventEmitter(), { destroy: () => undefined });
    const req = Object.assign(new EventEmitter(), {
      setEncoding: () => undefined,
      setTimeout: (ms: number, cb: () => void) => void setTimeout(cb, ms),
      end: () => undefined,
    });
    const open = (() => Object.assign(session, { request: () => req })) as unknown as typeof connect;
    return { open, session, req };
  }
  const args = ['h', '/p', {}, ''] as const;

  it('rejects when APNs accepts the stream and never answers', async () => {
    const { open } = fakeOpen();
    await expect(http2Request(20, open)(...args)).rejects.toThrow('timed out');
  });

  it('rejects when the stream or session closes without an end', async () => {
    const a = fakeOpen();
    const pa = http2Request(1000, a.open)(...args);
    a.req.emit('close');
    await expect(pa).rejects.toThrow('stream closed');
    const b = fakeOpen();
    const pb = http2Request(1000, b.open)(...args);
    b.session.emit('close');
    await expect(pb).rejects.toThrow('session closed');
  });

  it('resolves the response when the stream ends normally', async () => {
    const { open, req } = fakeOpen();
    const p = http2Request(1000, open)(...args);
    req.emit('response', { ':status': 410 });
    req.emit('data', '{"reason":"Unregistered"}');
    req.emit('end');
    req.emit('close');
    await expect(p).resolves.toEqual({ status: 410, body: '{"reason":"Unregistered"}' });
  });

  it('closes the session and rejects when the request throws after it opened', async () => {
    let destroyed = 0;
    const session = Object.assign(new EventEmitter(), {
      destroy: () => {
        destroyed += 1;
      },
      request: () => {
        throw new TypeError('Invalid value for header');
      },
    });
    const open = (() => session) as unknown as typeof connect;
    await expect(http2Request(1000, open)(...args)).rejects.toThrow('Invalid value for header');
    expect(destroyed).toBe(1);
  });

  it('maps a stalled request to retry through the transport', async () => {
    const { open } = fakeOpen();
    const t = apnsTransport(creds, { request: http2Request(20, open) });
    expect(await t.send(device, push)).toBe('retry');
  });
});
