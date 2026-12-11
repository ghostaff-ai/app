import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmLogin, connectLogin, disconnectLogin, EngineError, reloginLogin } from '../src/services';

// A broker signed in with the person's own phone and PIN (personal-finance.md): Trade Republic. The app sends the
// login once, then asks every few seconds whether the person approved it in the broker's app.

const engine = { url: 'https://engine.test/', token: async () => 'tok' };

/** The engine answering every call with `answer`, recording what it was asked. */
function engineAnswering(answer: unknown, status = 200) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(answer), { status }));
  vi.stubGlobal('fetch', fetch);
  return () => fetch.mock.calls.map(([url, init]) => ({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined }));
}

describe('a broker signed in with its own login', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the phone and the PIN once and keeps only what is pending', async () => {
    const asked = engineAnswering({ pendingId: 'p1' });
    expect(await connectLogin(engine, { orgId: 'o1', provider: 'traderepublic', phone: '+34600000000', pin: '1234' })).toEqual({ pendingId: 'p1' });
    expect(asked()).toEqual([
      { url: 'https://engine.test/connections/logins/traderepublic', method: 'POST', body: { orgId: 'o1', phone: '+34600000000', pin: '1234' } },
    ]);
  });

  it('asks whether the person approved it, and hears ok, waiting or expired', async () => {
    const asked = engineAnswering({ result: 'waiting' });
    expect(await confirmLogin(engine, { orgId: 'o1', provider: 'traderepublic', pendingId: 'p1' })).toBe('waiting');
    expect(asked()).toEqual([{ url: 'https://engine.test/connections/logins/traderepublic/confirm', method: 'POST', body: { orgId: 'o1', pendingId: 'p1' } }]);
  });

  it('signs in again with what the engine keeps, and removes it', async () => {
    const asked = engineAnswering({ pendingId: 'p2' });
    expect(await reloginLogin(engine, { orgId: 'o1', provider: 'traderepublic' })).toEqual({ pendingId: 'p2' });
    await disconnectLogin(engine, 'o1', 'traderepublic');
    expect(asked()).toEqual([
      { url: 'https://engine.test/connections/logins/traderepublic/relogin', method: 'POST', body: { orgId: 'o1' } },
      { url: 'https://engine.test/connections/logins/traderepublic?org=o1', method: 'DELETE', body: undefined },
    ]);
  });

  it('throws the engine\'s refusal with its code', async () => {
    engineAnswering({ error: 'not_yours', message: 'started by someone else' }, 403);
    const refused = confirmLogin(engine, { orgId: 'o1', provider: 'traderepublic', pendingId: 'p1' });
    await expect(refused).rejects.toBeInstanceOf(EngineError);
    await expect(refused).rejects.toMatchObject({ code: 'not_yours', status: 403 });
  });
});
