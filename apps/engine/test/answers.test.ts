// GET /answers (answers.ts, approvals-and-autonomy.md PR 1): a system outside Ghostaff reads people's
// answers with an owner's read key, within its scope, and nothing without a valid one.

import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { type AnswerOut, type AnswerQuery, type AnswersStore, covers, keyHash, scopeFilter } from '../src/answers';
import { NoteLimiter } from '../src/transcribe';

const KEY = `gak_${'a'.repeat(64)}`;
const ORG = '10000000-0000-0000-0000-000000000001';
const REDES = '30000000-0000-0000-0000-000000000001';
const OTRO = '30000000-0000-0000-0000-000000000002';
const SCOPE = [`tray:${REDES}/piezas`];

function setup(opts: { scope?: string[]; limiter?: NoteLimiter } = {}) {
  const asked: Array<{ orgId: string; scope: string[]; q: AnswerQuery }> = [];
  const touched: string[] = [];
  const answer: AnswerOut = {
    id: 'x1', source: 'tray', agent_id: REDES, decision_id: null, record_id: null, tray: 'piezas', item: 'reel-1',
    action: 'sale', answer: null, note: null, answer_text: null, answered_by_name: 'Ana', answered_at: '2026-12-12T10:00:00.000Z', undone_at: null,
    changed_at: '2026-12-12T10:00:00.000Z',
  };
  const store: AnswersStore = {
    keyByHash: async (h) => (h === keyHash(KEY) ? { id: 'k1', orgId: ORG, scope: opts.scope ?? SCOPE } : null),
    agentOf: async (orgId, v) => (orgId === ORG && (v === 'redes' || v === REDES) ? REDES : null),
    answers: async (orgId, scope, q) => (asked.push({ orgId, scope, q }), [answer]),
    touch: async (id) => void touched.push(id),
  };
  const app = createApp({
    store: {} as never,
    vault: {} as never,
    checks: {} as never,
    userFromToken: async () => null,
    chat: {} as never,
    accounts: {} as never,
    actions: {} as never,
    answers: { store, ...(opts.limiter ? { limiter: opts.limiter } : {}) },
  });
  const get = (path: string, key: string | null = KEY) => app.request(path, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
  return { get, asked, touched, answer };
}

describe('GET /answers', () => {
  it('reads the key\'s own organisation\'s answers within its scope, narrowed as asked', async () => {
    const { get, asked, touched, answer } = setup();
    const res = await get('/answers?agent=redes&tray=piezas&item=reel-1&since=2026-12-12T09:00:00.123456%2B00:00&limit=10');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answers: [answer] });
    expect(asked).toEqual([{ orgId: ORG, scope: SCOPE, q: { agentId: REDES, tray: 'piezas', item: 'reel-1', since: '2026-12-12T09:00:00.123456+00:00', limit: 10 } }]);
    expect(touched).toEqual(['k1']);
  });

  it('refuses without a key, with a wrong one, or with a person\'s token, the same way', async () => {
    const { get, asked } = setup();
    for (const key of [null, `gak_${'b'.repeat(64)}`, 'eyJhbGciOi.person.token']) {
      const res = await get('/answers', key);
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: 'unauthorized' });
    }
    expect(asked).toEqual([]);
  });

  it('refuses a bad filter', async () => {
    const { get } = setup();
    expect((await get('/answers?limit=501')).status).toBe(400);
    expect((await get('/answers?since=ayer')).status).toBe(400);
    expect((await get('/answers?since=2026-12-12')).status).toBe(400);
    expect((await get('/answers?tray=Piezas,x')).status).toBe(400);
  });

  it('refuses an agent that isn\'t there exactly like one out of scope, so a key can\'t probe which exist', async () => {
    const { get, asked } = setup({ scope: [`tray:${OTRO}/piezas`] });
    const missing = await get('/answers?agent=otro');
    const hidden = await get('/answers?agent=redes');
    expect([missing.status, hidden.status]).toEqual([403, 403]);
    expect(await missing.json()).toEqual(await hidden.json());
    expect(asked).toEqual([]);
  });

  it('refuses a tray the key does not read, so «nobody answered» never stands in for «can\'t read»', async () => {
    const { get, asked } = setup();
    for (const path of ['/answers?agent=redes&tray=otra', '/answers?tray=otra']) {
      const res = await get(path);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'out_of_scope' });
    }
    expect(asked).toEqual([]);
    expect((await get('/answers?tray=piezas')).status).toBe(200);
    expect((await get('/answers?agent=redes')).status).toBe(200);
  });

  it('reads an agent\'s decisions with a decisions key, never its trays', async () => {
    const { get } = setup({ scope: ['decisions'] });
    expect((await get('/answers?agent=redes')).status).toBe(200);
    expect((await get('/answers?agent=redes&tray=piezas')).status).toBe(403);
  });

  it('stops a key that calls too often', async () => {
    const { get } = setup({ limiter: new NoteLimiter({ max: 1 }) });
    expect((await get('/answers')).status).toBe(200);
    expect((await get('/answers')).status).toBe(429);
  });

  it('reads nothing for a scope it does not know', async () => {
    const { get, asked } = setup({ scope: ['future:x'] });
    expect(await (await get('/answers')).json()).toEqual({ answers: [] });
    expect(asked).toEqual([]);
  });

  it('says which narrowing a scope reaches', () => {
    const scope = ['decisions', `tray:${REDES}/piezas`];
    expect(covers(scope, null, null)).toBe(true);
    expect(covers(scope, OTRO, null)).toBe(true); // its decisions
    expect(covers([`tray:${REDES}/piezas`], OTRO, null)).toBe(false);
    expect(covers(scope, REDES, 'piezas')).toBe(true);
    expect(covers(scope, OTRO, 'piezas')).toBe(false);
    expect(covers(scope, null, 'piezas')).toBe(true);
    expect(covers(scope, REDES, 'otra')).toBe(false);
    expect(covers(['future:x'], REDES, null)).toBe(false);
  });

  it('turns a scope into the filter, never letting a value through that isn\'t one', () => {
    expect(scopeFilter(['decisions', `tray:${REDES}/piezas`])).toBe(`source.eq.decision,and(source.eq.tray,agent_id.eq.${REDES},tray.eq.piezas)`);
    expect(scopeFilter([`tray:${REDES}/piezas),or(source.eq.decision`])).toBeNull();
  });
});
