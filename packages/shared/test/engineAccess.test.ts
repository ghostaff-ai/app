import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerPhotoProposal } from '../src/services';

// The engine is reached with the person's Supabase access token. It is asked for on every call,
// never kept: the session can be refreshed where the app hears nothing of it (the share extension
// refreshes it in the keychain), and a kept token then expires while the screen still holds it.
// On 2026-12-02 that turned every call to the engine into a 401 for minutes, and the decision
// deck put back a card its owner had answered.
describe('the engine access', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the token on each call, so a refreshed session is used at once', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const tokens = ['old', 'refreshed'];
    const engine = { url: 'https://engine.test', token: vi.fn(async () => tokens.shift()!) };

    await answerPhotoProposal(engine, 'a1', 'Proveedores', 'add');
    await answerPhotoProposal(engine, 'a1', 'Proveedores', 'add');

    expect(engine.token).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.map(([, init]) => (init.headers as Record<string, string>).Authorization)).toEqual(['Bearer old', 'Bearer refreshed']);
  });

  it('sends nothing when there is no token to send', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const engine = { url: 'https://engine.test', token: async () => Promise.reject(new Error('No hay sesión: vuelve a entrar.')) };

    await expect(answerPhotoProposal(engine, 'a1', 'Proveedores', 'add')).rejects.toThrow('No hay sesión');
    expect(fetch).not.toHaveBeenCalled();
  });
});
