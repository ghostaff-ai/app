import { describe, expect, it } from 'vitest';
import { checkableMaker, MAKER_NAMES } from '@ghostaff/shared';
import { makerKeyCheck } from '../src/keyCheck';
import { MAKERS } from '../../runner/src/keyProxy';

// Trying a key with its maker (secrets-from-the-app.md, slice 3): only a read-only call, the value only in a
// header to the maker itself, and only a clear «wrong key» refuses it.

const VALUE = 'sk_eleven_aaaaaaaaaaaaaaaa1234';
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function fetcher(res: Response | Error) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (res instanceof Error) throw res;
    return res;
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('which maker a key is for', () => {
  it('reads its maker, name and label', () => {
    expect(checkableMaker({ maker: null, name: 'elevenlabs', label: 'Voz' })).toBe('elevenlabs');
    expect(checkableMaker({ maker: null, name: 'voz', label: 'Clave de Eleven Labs' })).toBe('elevenlabs');
    expect(checkableMaker({ maker: null, name: 'meta-token', label: 'Token' })).toBe('meta');
    expect(checkableMaker({ maker: 'instagram', name: 'redes', label: 'Redes' })).toBe('meta');
    expect(checkableMaker({ maker: 'stripe', name: 'cobros', label: 'Cobros de Facebook' })).toBeNull();
    expect(checkableMaker({ maker: null, name: 'metabase', label: 'Metabase' })).toBeNull();
    expect(checkableMaker({ maker: null, name: 'correo-info', label: 'Contraseña de info@' })).toBeNull();
  });
});

describe('ElevenLabs', () => {
  const key = { maker: null, name: 'elevenlabs', label: 'ElevenLabs' };

  it('asks GET /v1/user with the key in its header, and nothing else', async () => {
    const { f, calls } = fetcher(answer(200, { subscription: {} }));
    expect(await makerKeyCheck(f)(key, VALUE)).toBe('ok');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.elevenlabs.io/v1/user');
    expect(calls[0]!.init.method ?? 'GET').toBe('GET');
    expect(calls[0]!.init.headers).toEqual({ 'xi-api-key': VALUE });
  });

  it('refuses only an invalid key; one limited to other permissions is kept', async () => {
    expect(await makerKeyCheck(fetcher(answer(401, { detail: { status: 'invalid_api_key' } })).f)(key, VALUE)).toBe('refused');
    expect(await makerKeyCheck(fetcher(answer(401, { detail: { status: 'missing_permissions' } })).f)(key, VALUE)).toBe('unchecked');
    expect(await makerKeyCheck(fetcher(answer(500, {})).f)(key, VALUE)).toBe('unchecked');
  });
});

describe('Meta', () => {
  const key = { maker: null, name: 'meta-token', label: 'Meta' };

  it('asks GET /me with the token as a bearer, never in the address', async () => {
    const { f, calls } = fetcher(answer(200, { id: '1' }));
    expect(await makerKeyCheck(f)(key, VALUE)).toBe('ok');
    expect(calls[0]!.url).toBe('https://graph.facebook.com/me');
    expect(calls[0]!.url).not.toContain(VALUE);
    expect(calls[0]!.init.headers).toEqual({ Authorization: `Bearer ${VALUE}` });
  });

  it('refuses a token Meta calls invalid or expired (190), keeps it on anything else', async () => {
    expect(await makerKeyCheck(fetcher(answer(400, { error: { code: 190 } })).f)(key, VALUE)).toBe('refused');
    expect(await makerKeyCheck(fetcher(answer(400, { error: { code: 4 } })).f)(key, VALUE)).toBe('unchecked');
  });
});

it('a key for no maker we know is never sent anywhere, and a maker that is down stores it unchecked', async () => {
  const none = fetcher(answer(200, {}));
  expect(await makerKeyCheck(none.f)({ maker: null, name: 'banco', label: 'Banco' }, VALUE)).toBe('unchecked');
  expect(none.calls).toEqual([]);
  expect(await makerKeyCheck(fetcher(new TypeError('fetch failed')).f)({ maker: null, name: 'elevenlabs', label: 'x' }, VALUE)).toBe('unchecked');
});

describe('the makers the engine names in a run’s spec', () => {
  it('are the ones the runner holds keys for: it refuses a spec with any other', () => {
    expect(Object.keys(MAKER_NAMES).sort()).toEqual(Object.keys(MAKERS).sort());
  });
});
