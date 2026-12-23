import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { signedInUser } from '../src/signedIn';
import { MemoryVault } from '../src/vault';

/** The real auth client over an answer of ours, so what counts as «down» is what the library really gives. */
const authAnswering = (answer: () => Response | Promise<Response>) =>
  createClient('https://db.test', 'key', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async () => answer() } }).auth;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const appWith = (userFromToken: (t: string) => Promise<string | null>) =>
  createApp({ store: {} as never, vault: new MemoryVault(), checks: {} as never, userFromToken, chat: {} as never, accounts: {} as never, actions: {} as never });
const ask = (answer: () => Response | Promise<Response>) => {
  const auth = authAnswering(answer);
  return appWith(async (t) => (await signedInUser(auth, t))?.id ?? null).request('/channels', { headers: { Authorization: 'Bearer a.b.c' } });
};

describe('who is asking', () => {
  it('is let in with a good token', async () => {
    expect((await ask(() => json(200, { id: 'ana', aud: 'authenticated' }))).status).toBe(200);
  });

  it('is told to sign in when Supabase refuses the token', async () => {
    for (const refused of [json(403, { error_code: 'bad_jwt', msg: 'token is expired' }), json(403, { error_code: 'session_not_found', msg: 'gone' }), json(401, { msg: 'no' })]) {
      const res = await ask(() => refused);
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: 'unauthorized' });
    }
  });

  // 2026-12-22: Supabase timed out for minutes, and the app told people their sign-in had ended.
  it('is told to try again, not that the sign-in ended, when Supabase does not answer', async () => {
    const down = [() => new Response('<!DOCTYPE html><title>522: Connection timed out</title>', { status: 522 }), () => json(500, { msg: 'x' }), () => json(429, { msg: 'slow down' }), () => Promise.reject(new TypeError('fetch failed'))];
    for (const answer of down) {
      const res = await ask(answer);
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ error: 'unavailable' });
    }
  });
});
