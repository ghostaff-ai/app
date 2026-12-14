// POST /avisos (outsideAvisos.ts, ordago-notices-off-telegram.md): a system outside Ghostaff fires an agent's aviso
// with an owner's key, only one its scope names. Posting once, and who is told, are the database's
// (outsideAvisos.db.test.ts, outside_avisos.test.sql).

import { describe, expect, it } from 'vitest';
import { keyHash } from '../src/answers';
import { createApp } from '../src/app';
import type { OutsideAviso } from '../src/outsideAvisos';
import { NoteLimiter } from '../src/transcribe';

const KEY = `gak_${'a'.repeat(64)}`;
const ORG = '10000000-0000-0000-0000-000000000001';
const DEV = '30000000-0000-0000-0000-000000000001';
const BODY = { agent: 'desarrollo', aviso: 'fallo-grave', event: 'crash-1', text: 'La app se cierra sola.' };

function setup(opts: { scope?: string[]; limiter?: NoteLimiter; repeated?: boolean } = {}) {
  const fired: OutsideAviso[] = [];
  const looked: string[] = [];
  const app = createApp({
    store: {} as never,
    vault: {} as never,
    checks: {} as never,
    userFromToken: async () => null,
    chat: {} as never,
    accounts: {} as never,
    actions: {} as never,
    outsideAvisos: {
      store: {
        keyByHash: async (h) => (h === keyHash(KEY) ? { id: 'k1', orgId: ORG, scope: opts.scope ?? [`aviso:${DEV}/fallo-grave`] } : null),
        agentOf: async (orgId, v) => (looked.push(v), orgId === ORG && (v === 'desarrollo' || v === DEV) ? DEV : null),
        fire: async (a) => (fired.push(a), opts.repeated ? null : 'm1'),
      },
      ...(opts.limiter ? { limiter: opts.limiter } : {}),
    },
  });
  const post = (body: unknown, key: string | null = KEY) =>
    app.request('/avisos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { post, fired, looked };
}

describe('POST /avisos', () => {
  it('fires the aviso its key names, with its link under the words', async () => {
    const { post, fired } = setup();
    const res = await post({ ...BODY, link: 'https://example.com/run/1' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ posted: true });
    expect(fired).toEqual([
      { keyId: 'k1', agentId: DEV, aviso: 'fallo-grave', event: 'crash-1', text: 'La app se cierra sola.\n\nhttps://example.com/run/1', quiet: false },
    ]);
  });

  it('passes on that it is quiet, and says when the event was already in', async () => {
    const { post, fired } = setup({ repeated: true });
    expect(await (await post({ ...BODY, agent: DEV, quiet: true })).json()).toEqual({ posted: false });
    expect(fired[0]).toMatchObject({ agentId: DEV, quiet: true });
  });

  it('refuses without a key, with a wrong one, or with a person\'s token, the same way', async () => {
    const { post, fired } = setup();
    for (const key of [null, `gak_${'b'.repeat(64)}`, 'eyJhbGciOi.person.token']) {
      const res = await post(BODY, key);
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: 'unauthorized' });
    }
    expect(fired).toEqual([]);
  });

  it('refuses an aviso or an agent the key does not name, whether or not it exists', async () => {
    const { post, fired } = setup();
    for (const body of [{ ...BODY, aviso: 'otro' }, { ...BODY, agent: 'nadie' }]) {
      const res = await post(body);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'out_of_scope' });
    }
    expect(fired).toEqual([]);
  });

  it('lets a key that only reads fire nothing, and tells it nothing of the agents', async () => {
    const { post, fired, looked } = setup({ scope: ['decisions', `tray:${DEV}/fallo-grave`] });
    expect((await post(BODY)).status).toBe(403);
    expect(looked).toEqual([]);
    expect(fired).toEqual([]);
  });

  it.each([
    ['no body', 'not json'],
    ['no text', { ...BODY, text: '  ' }],
    ['no event', { ...BODY, event: undefined }],
    ['words too long', { ...BODY, text: 'x'.repeat(3501) }],
    ['a link that is not the web', { ...BODY, link: 'javascript:alert(1)' }],
    ['a quiet that is not a yes or no', { ...BODY, quiet: 'yes' }],
  ])('refuses %s', async (_what, body) => {
    const { post, fired } = setup();
    expect((await post(body)).status).toBe(400);
    expect(fired).toEqual([]);
  });

  it('stops a key that repeats itself too much', async () => {
    const { post, fired } = setup({ limiter: new NoteLimiter({ max: 1 }) });
    expect((await post(BODY)).status).toBe(200);
    expect((await post({ ...BODY, event: 'crash-2' })).status).toBe(429);
    expect(fired).toHaveLength(1);
  });
});
