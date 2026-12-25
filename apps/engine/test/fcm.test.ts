import { describe, expect, it } from 'vitest';
import { fcmTransport } from '../src/push/fcm';
import type { Device, Push } from '../src/push/transport';

const device: Device = { token: 'tok-a', platform: 'android', apnsEnvironment: null, bundleId: 'app.ghostaff', clears: true };
const push: Push = { title: 'Ana', body: 'Tienes una decisión', data: { kind: 'reply', orgId: 'org-1', route: '/chat/a1' }, collapseId: 'c1' };

function transportAnswering(status: number, json: unknown = {}) {
  const calls: Array<{ url: string; auth: string | null; body: unknown }> = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, auth: new Headers(init.headers).get('authorization'), body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
  return { transport: fcmTransport('proj-1', { accessToken: async () => 'at-1', fetch: f }), calls };
}

describe('FCM transport', () => {
  it('posts the v1 message with the access token', async () => {
    const { transport, calls } = transportAnswering(200);
    expect(await transport.send(device, push)).toBe('delivered');
    expect(calls[0]).toEqual({
      url: 'https://fcm.googleapis.com/v1/projects/proj-1/messages:send',
      auth: 'Bearer at-1',
      body: {
        message: {
          token: 'tok-a',
          notification: { title: 'Ana', body: 'Tienes una decisión' },
          // The tag makes a conversation's newer notification replace the one on screen, and says which screen clears it.
          data: { kind: 'reply', orgId: 'org-1', route: '/chat/a1', tag: 'org-1|/chat/a1|c1' },
          android: { priority: 'high', collapse_key: 'c1', notification: { channel_id: 'default', tag: 'org-1|/chat/a1|c1' } },
        },
      },
    });
  });

  it('without a collapse id (the daily one) sends no collapse_key, and still a tag, so opening its screen clears it', async () => {
    const { transport, calls } = transportAnswering(200);
    await transport.send(device, { ...push, data: { kind: 'daily', route: '/decisiones' }, collapseId: null });
    const android = (calls[0]!.body as { message: { android: { notification: object } } }).message.android;
    expect(android).not.toHaveProperty('collapse_key');
    expect(android.notification).toEqual({ channel_id: 'default', tag: '|/decisiones|' });
  });

  it('a silent one carries only data, so Android draws nothing, and folds with the pushes of its chat', async () => {
    const { transport, calls } = transportAnswering(200);
    const data = { kind: 'clear', thread: 'c1', sentAt: '1' };
    await transport.send(device, { title: '', body: '', data, collapseId: 'c1', silent: true });
    expect((calls[0]!.body as { message: object }).message).toEqual({ token: 'tok-a', data, android: { priority: 'normal', collapse_key: 'c1' } });
  });

  it('maps failures to a verdict', async () => {
    expect(await transportAnswering(404, { error: { status: 'NOT_FOUND' } }).transport.send(device, push)).toBe('dead');
    expect(
      await transportAnswering(400, {
        error: { status: 'INVALID_ARGUMENT', details: [{ errorCode: 'UNREGISTERED' }] },
      }).transport.send(device, push),
    ).toBe('dead');
    expect(
      await transportAnswering(400, {
        error: { status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' },
      }).transport.send(device, push),
    ).toBe('dead');
    expect(
      await transportAnswering(400, {
        error: { status: 'INVALID_ARGUMENT', message: 'Invalid JSON payload received.' },
      }).transport.send(device, push),
    ).toBe('retry');
    expect(await transportAnswering(429).transport.send(device, push)).toBe('retry');
    expect(await transportAnswering(500).transport.send(device, push)).toBe('retry');
  });

  it('retries when the network or the access token fails', async () => {
    const down = fcmTransport('p', {
      accessToken: async () => 'at',
      fetch: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });
    expect(await down.send(device, push)).toBe('retry');
    const noToken = fcmTransport('p', {
      accessToken: async () => {
        throw new Error('no creds');
      },
      fetch: (async () => new Response('{}')) as unknown as typeof fetch,
    });
    expect(await noToken.send(device, push)).toBe('retry');
  });

  it('gives up on a request that never answers: retry after the timeout', async () => {
    const hang = (async (_url: string, init: RequestInit = {}) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      })) as unknown as typeof fetch;
    const t = fcmTransport('p', { accessToken: async () => 'at', fetch: hang, timeoutMs: 20 });
    expect(await t.send(device, push)).toBe('retry');
  });

  it('gives up on an access token that never comes', async () => {
    let fetched = false;
    const t = fcmTransport('p', {
      accessToken: () => new Promise<string>(() => {}),
      fetch: (async () => {
        fetched = true;
        return new Response('{}');
      }) as unknown as typeof fetch,
      timeoutMs: 20,
    });
    expect(await t.send(device, push)).toBe('retry');
    expect(fetched).toBe(false);
  });
});
