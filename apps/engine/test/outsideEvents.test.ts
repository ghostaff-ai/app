// POST /events (outsideEvents.ts): a system outside Ghostaff puts an agent to work with an owner's key. The database's
// own checks are tried against Postgres (outsideEvents.db.test.ts, outside_events.test.sql).

import { describe, expect, it } from 'vitest';
import { keyHash } from '../src/answers';
import { createApp } from '../src/app';
import type { OutsideEvent } from '../src/outsideEvents';
import { NoteLimiter } from '../src/transcribe';

const ORG = '10000000-0000-0000-0000-000000000001';
const AGENT = '30000000-0000-0000-0000-000000000001';
const KEY = `gak_${'a'.repeat(64)}`;
const BODY = { agent: 'comunidad', event: 'report:1', text: 'Denuncia de una publicación' };

function setup(opts: { scope?: string[]; limiter?: NoteLimiter; repeated?: boolean } = {}) {
  const queued: OutsideEvent[] = [];
  const looked: string[] = [];
  const app = createApp({
    store: {} as never,
    vault: {} as never,
    checks: {} as never,
    userFromToken: async () => null,
    chat: {} as never,
    accounts: {} as never,
    actions: {} as never,
    outsideEvents: {
      store: {
        keyByHash: async (h) => (h === keyHash(KEY) ? { id: 'k1', orgId: ORG, scope: opts.scope ?? [`wake:${AGENT}`] } : null),
        agentOf: async (orgId, v) => (looked.push(v), orgId === ORG && (v === 'comunidad' || v === AGENT) ? AGENT : null),
        queue: async (e) => (queued.push(e), opts.repeated ? null : 'e1'),
      },
      ...(opts.limiter ? { limiter: opts.limiter } : {}),
    },
  });
  const post = (body: unknown, key: string | null = KEY) =>
    app.request('/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
    });
  return { post, queued, looked };
}

describe('POST /events', () => {
  it('keeps the event for the agent its key names, with its link under the words', async () => {
    const { post, queued } = setup();
    const res = await post({ ...BODY, link: 'https://example.com/health' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: true });
    expect(queued).toEqual([{ keyId: 'k1', agentId: AGENT, event: 'report:1', text: 'Denuncia de una publicación\n\nhttps://example.com/health' }]);
  });

  it('says when the event was already in', async () => {
    expect(await (await setup({ repeated: true }).post(BODY)).json()).toEqual({ queued: false });
  });

  it('refuses no key, a wrong one, and one that does not wake that agent', async () => {
    const { post, queued } = setup();
    expect((await post(BODY, null)).status).toBe(401);
    expect((await post(BODY, `gak_${'b'.repeat(64)}`)).status).toBe(401);
    expect((await post({ ...BODY, agent: 'finanzas' })).status).toBe(403);
    const fires = setup({ scope: [`aviso:${AGENT}/fallo-grave`] });
    expect((await fires.post(BODY)).status).toBe(403);
    expect(fires.looked).toEqual([]);
    expect([...queued, ...fires.queued]).toEqual([]);
  });

  it('refuses an event without its words or id, a link that is not the web, and too many', async () => {
    const { post, queued } = setup({ limiter: new NoteLimiter({ max: 1 }) });
    expect((await post({ ...BODY, text: ' ' })).status).toBe(400);
    expect((await post({ ...BODY, event: undefined })).status).toBe(400);
    expect((await post({ ...BODY, link: 'javascript:alert(1)' })).status).toBe(400);
    expect((await post({ ...BODY, text: 'x'.repeat(20_000) })).status).toBe(413);
    expect((await post(BODY)).status).toBe(200);
    expect((await post({ ...BODY, event: 'report:2' })).status).toBe(429);
    expect(queued).toHaveLength(1);
  });
});
