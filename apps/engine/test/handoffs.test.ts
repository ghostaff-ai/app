// A run asking its person to take over the browser (handoffs.ts): what the engine checks and answers; who is asked,
// when, and the deadlines are the database's (handoffs.db.test.ts, browser_handoffs.test.sql).

import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatDeps } from '../src/chat';
import { closeHandoff, type HandoffDeps, type HandoffStore, openHandoff, pollHandoff, REFUSALS, relayToken } from '../src/handoffs';
import type { JobDeps } from '../src/jobs';
import { hashNonce } from '../src/runner';

const RUNNER = 'runner@ghostaff.iam.gserviceaccount.com';
const NONCE = 'n'.repeat(40);
const RUN = '40000000-0000-0000-0000-000000000001';
const ORG = '10000000-0000-0000-0000-000000000001';
const AGENT = '20000000-0000-0000-0000-000000000001';
const HANDOFF = '60000000-0000-0000-0000-000000000001';
const SECRET = 'jwt-secret-for-tests';
const MOTIVO = 'Necesito que inicies sesión en el banco, con tu contraseña SECRETA-7731';

function setup(opts: { opened?: { id: string; openBy: string; tokenUntil: string } | { refused: string }; relay?: boolean } = {}) {
  const calls: string[] = [];
  const store: HandoffStore = {
    open: async (run, motivo, que) => (calls.push(`open ${run} ${motivo} ${que}`), opts.opened ?? { id: HANDOFF, openBy: '2026-12-19T10:10:00Z', tokenUntil: '2026-12-19T10:41:00Z' }),
    poll: async (h, run, active) => (calls.push(`poll ${h} ${run} ${active}`), { status: 'live', reason: null }),
    close: async (h, run) => void calls.push(`close ${h} ${run}`),
    expire: async () => 0,
  };
  const hand: HandoffDeps = { store, relay: opts.relay === false ? null : { url: 'http://127.0.0.1:54321', anonKey: 'anon-public', jwtSecret: SECRET } };
  const jobs = {
    jobs: { run: async (id: string) => (id === RUN ? { id: RUN, orgId: ORG, agentId: AGENT, state: 'running', specFetched: true, nonceHash: hashNonce(NONCE) } : null) },
    runner: { job: { identity: RUNNER } },
  } as unknown as JobDeps;
  const chat = { chat: { agent: async () => ({ id: AGENT, orgId: ORG }) } } as unknown as ChatDeps;
  return { calls, hand, jobs, chat };
}

const lines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => String(c[0]));

afterEach(() => vi.restoreAllMocks());

describe('relayToken', () => {
  it('is an HS256 JWT of the hand-off, valid until the given time, that the secret verifies', () => {
    const until = new Date(Date.now() + 41 * 60_000);
    const [head, body, sig] = relayToken(SECRET, HANDOFF, until).split('.');
    expect(JSON.parse(Buffer.from(head!, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(body!, 'base64url').toString());
    expect(claims).toMatchObject({ role: 'browser_relay', handoff: HANDOFF, exp: Math.floor(until.getTime() / 1000) });
    expect(claims.iat).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    expect(sig).toBe(createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url'));
    expect(sig).not.toBe(createHmac('sha256', 'another').update(`${head}.${body}`).digest('base64url'));
  });
});

describe('opening a hand-off', () => {
  it('answers with the channel the runner joins, and a token for this hand-off only', async () => {
    const t = setup();
    const out = (await openHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, { nonce: NONCE, motivo: ' Inicia sesión ', que_hacer: 'Hasta ver el panel' })) as { relay: { token: string } };
    expect(out).toMatchObject({ handoff: HANDOFF, openBy: '2026-12-19T10:10:00Z', relay: { url: 'http://127.0.0.1:54321', apikey: 'anon-public', topic: `handoff:${HANDOFF}` } });
    expect(JSON.parse(Buffer.from(out.relay.token.split('.')[1]!, 'base64url').toString())).toMatchObject({ handoff: HANDOFF, exp: Date.parse('2026-12-19T10:41:00Z') / 1000 });
    expect(t.calls).toEqual([`open ${RUN} Inicia sesión Hasta ver el panel`]);
  });

  it.each(Object.entries(REFUSALS))('says %s in words, as a cancelado', async (code, words) => {
    const t = setup({ opened: { refused: code } });
    expect(await openHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, { nonce: NONCE, motivo: 'x' })).toEqual({ outcome: 'cancelado', reason: words });
  });

  it('has the Spanish words for each refusal the database gives', () => {
    expect(REFUSALS).toEqual({
      quiet_hours: 'fuera de horario',
      nobody: 'no hay nadie a quien pedírselo',
      no_time: 'no queda tiempo en esta ejecución',
      too_many: 'ya has pedido ayuda 6 veces en esta ejecución',
      one_open: 'ya hay una petición abierta',
      no_browser: 'esta ejecución no tiene navegador',
    });
  });

  it.each([
    ['no motivo', { motivo: '' }],
    ['a blank motivo', { motivo: '   ' }],
    ['a motivo of 201 characters', { motivo: 'a'.repeat(201) }],
    // The database takes the level tags out, even nested, and would then refuse it: refused here first, as the rest.
    ['a motivo of level tags alone', { motivo: ' <nivel></NIVEL> <niv<aviso>el></nivel> ' }],
    ['a que_hacer of 501 characters', { motivo: 'x', que_hacer: 'a'.repeat(501) }],
  ])('refuses %s with 400 before the store', async (_, body) => {
    const t = setup();
    await expect(openHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, { nonce: NONCE, ...body })).rejects.toMatchObject({ status: 400 });
    expect(t.calls).toEqual([]);
  });

  it('takes a motivo of 200 characters and a que_hacer of 500', async () => {
    const t = setup();
    await openHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, { nonce: NONCE, motivo: 'a'.repeat(200), que_hacer: 'b'.repeat(500) });
    expect(t.calls).toHaveLength(1);
  });

  it('counts a motivo as the database will, without its level tags', async () => {
    const t = setup();
    await openHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, { nonce: NONCE, motivo: `<nivel>${'a'.repeat(200)}</nivel>` });
    expect(t.calls).toEqual([`open ${RUN} ${'a'.repeat(200)} null`]);
  });

  it("refuses another run's nonce and another account with 403, before the store", async () => {
    const t = setup();
    await expect(openHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, { nonce: 'o'.repeat(40), motivo: 'x' })).rejects.toMatchObject({ status: 403 });
    await expect(openHandoff(t.chat, t.jobs, t.hand, 'other@x.iam.gserviceaccount.com', RUN, { nonce: NONCE, motivo: 'x' })).rejects.toMatchObject({ status: 403 });
    await expect(openHandoff(t.chat, t.jobs, t.hand, RUNNER, '40000000-0000-0000-0000-0000000000ff', { nonce: NONCE, motivo: 'x' })).rejects.toMatchObject({ status: 403 });
    expect(t.calls).toEqual([]);
  });

  it('without the relay configured answers cancelado and logs engine.handoff.off', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = setup({ relay: false });
    expect(await openHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, { nonce: NONCE, motivo: MOTIVO })).toEqual({ outcome: 'cancelado', reason: 'la vista en directo no está configurada' });
    expect(lines(warn).join('\n')).toContain('engine.handoff.off');
    expect(t.calls).toEqual([]);
  });

  it('logs the run, the agent and the outcome, and never the motivo or the token', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const t = setup();
    const out = (await openHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, { nonce: NONCE, motivo: MOTIVO, que_hacer: 'detalle-privado' })) as { relay: { token: string } };
    const refused = setup({ opened: { refused: 'nobody' } });
    await openHandoff(refused.chat, refused.jobs, refused.hand, RUNNER, RUN, { nonce: NONCE, motivo: MOTIVO });
    const logged = lines(info).join('\n');
    expect(logged).toContain('engine.handoff.opened');
    expect(logged).toContain('engine.handoff.refused');
    expect(logged).toContain(RUN);
    expect(logged).not.toContain('SECRETA');
    expect(logged).not.toContain('detalle-privado');
    expect(logged).not.toContain(out.relay.token);
    expect(logged).not.toContain(NONCE);
  });
});

describe('polling and closing', () => {
  it('polls as the run, passes active on, and logs the end once it is over', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const t = setup();
    expect(await pollHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, HANDOFF, { nonce: NONCE, active: true })).toEqual({ status: 'live', reason: null });
    expect(t.calls).toEqual([`poll ${HANDOFF} ${RUN} true`]);
    expect(lines(info).join('\n')).not.toContain('engine.handoff.ended');
    t.hand.store.poll = async () => ({ status: 'cancelled', reason: 'no puedo' });
    await pollHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, HANDOFF, { nonce: NONCE, active: false });
    const ended = lines(info).join('\n');
    expect(ended).toContain('engine.handoff.ended');
    expect(ended).not.toContain('no puedo');
  });

  it('refuses a poll without active, a hand-off that is not an id, and a wrong nonce', async () => {
    const t = setup();
    await expect(pollHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, HANDOFF, { nonce: NONCE })).rejects.toMatchObject({ status: 400 });
    await expect(pollHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, 'nope', { nonce: NONCE, active: false })).rejects.toMatchObject({ status: 404 });
    await expect(pollHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, HANDOFF, { nonce: 'o'.repeat(40), active: false })).rejects.toMatchObject({ status: 403 });
    expect(t.calls).toEqual([]);
  });

  it("answers 404 for a hand-off that is not this run's", async () => {
    const t = setup();
    t.hand.store.poll = async () => Promise.reject(Object.assign(new Error('no such hand-off in this run'), { code: 'P0002' }));
    await expect(pollHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, HANDOFF, { nonce: NONCE, active: false })).rejects.toMatchObject({ status: 404 });
  });

  it('closes as the run', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const t = setup();
    expect(await closeHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, HANDOFF, { nonce: NONCE })).toEqual({ ok: true });
    expect(t.calls).toEqual([`close ${HANDOFF} ${RUN}`]);
    await expect(closeHandoff(t.chat, t.jobs, t.hand, RUNNER, RUN, HANDOFF, { nonce: 'o'.repeat(40) })).rejects.toMatchObject({ status: 403 });
  });
});
