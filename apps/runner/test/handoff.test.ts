import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Cdp } from '../src/cdp';
import { HANDOFF_TOOL, necesitoPersona } from '../src/handoff';
import type { HandoffDesk } from '../src/handoffDesk';
import type { joinRelay, RelayLink } from '../src/relay';
import type { startStreamer, Streamer } from '../src/streamer';

const RELAY = { url: 'https://db.example', apikey: 'anon-key', token: 'relay-token-secreto-123456', topic: 'handoff:h1' };
const OPENED = { handoff: 'h1', openBy: '2026-12-20T10:10:00Z', relay: RELAY };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** The engine as the runner asks it: each path's answers in order (the last one repeats). */
function engine(answers: Record<string, Array<(body: Record<string, unknown>) => Response>>) {
  const asked: Array<{ path: string; body: Record<string, unknown> }> = [];
  const ask = async (path: string, body: Record<string, unknown>) => {
    asked.push({ path, body });
    const list = answers[path];
    if (!list?.length) throw new Error(`unexpected ${path}`);
    return (list.length > 1 ? list.shift()! : list[0]!)(body);
  };
  return { ask, asked };
}

function fakeDesk() {
  const calls: string[] = [];
  let held = false;
  const desk: HandoffDesk = {
    serveGate: async () => ({ url: 'http://127.0.0.1:1', close() {} }),
    async hold(maxWaitMs) {
      calls.push(`hold ${maxWaitMs}`);
      held = true;
    },
    release() {
      calls.push('release');
      held = false;
    },
    held: () => held,
  };
  return { desk, calls };
}

const fakeCdp = (): Cdp => ({
  send: async () => ({}) as never,
  on: () => () => {},
  pages: async () => [{ id: 't1', url: 'https://portal.example/login', title: 'Entrar' }],
  close: async () => {},
});

function fakeRelay() {
  const handlers = new Map<string, Array<(p: unknown) => void>>();
  const joined: Array<Parameters<typeof joinRelay>[0]> = [];
  let closed = 0;
  const link: RelayLink = {
    send: async () => {},
    on: (event, cb) => void handlers.set(event, [...(handlers.get(event) ?? []), cb as (p: unknown) => void]),
    close: async () => void closed++,
  };
  const join = (async (relay: Parameters<typeof joinRelay>[0]) => {
    joined.push(relay);
    return link;
  }) as typeof joinRelay;
  return { join, joined, emit: (event: string, p: unknown = {}) => handlers.get(event)?.forEach((cb) => cb(p)), closed: () => closed };
}

function fakeStreamer() {
  let input: number | null = null;
  let stopped = 0;
  const streamer: Streamer = {
    page: async () => ({ url: 'https://portal.example/inicio', title: 'Tu cuenta' }),
    lastInputAt: () => input,
    async stop() {
      stopped++;
    },
  };
  const stream = (async () => streamer) as unknown as typeof startStreamer;
  return { stream, setInput: (at: number) => (input = at), stopped: () => stopped };
}

function setup(answers: Record<string, Array<(body: Record<string, unknown>) => Response>>, pollMs = 5_000) {
  const e = engine(answers);
  const d = fakeDesk();
  const r = fakeRelay();
  const s = fakeStreamer();
  const secrets: string[] = [];
  const errors: unknown[] = [];
  const tool = necesitoPersona({
    ask: e.ask,
    desk: d.desk,
    cdp: fakeCdp(),
    join: r.join,
    stream: s.stream,
    pollMs,
    onSecret: (x) => secrets.push(x),
    onError: (x) => errors.push(x),
  });
  return { tool, e, d, r, s, secrets, errors };
}

const answerOf = (out: { content: string; isError: boolean }) => {
  expect(out.isError).toBe(false);
  return JSON.parse(out.content) as Record<string, unknown>;
};

/** Lets every pending promise settle without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);

afterEach(() => vi.useRealTimers());

describe('necesito_persona (handoff.ts)', () => {
  it('is named necesito_persona and takes a motivo and an optional que_hacer', () => {
    const { tool } = setup({});
    expect(tool.spec.name).toBe(HANDOFF_TOOL);
    expect(HANDOFF_TOOL).toBe('necesito_persona');
    expect(tool.spec.description).toMatch(/^Si una página te pide iniciar sesión, un código que no puedes leer o un CAPTCHA/);
    expect(tool.spec.input_schema).toMatchObject({ type: 'object', required: ['motivo'], properties: { motivo: { maxLength: 200 }, que_hacer: { maxLength: 500 } } });
  });

  it('refuses a motivo of 201 characters, an empty one or a que_hacer of 501 without asking the engine', async () => {
    const { tool, e } = setup({});
    for (const input of [
      { motivo: 'x'.repeat(201) },
      { motivo: '   ' },
      // Only level tags, which the database takes out.
      { motivo: '<nivel></nivel> <AVISO>' },
      {},
      { motivo: 'Inicia sesión', que_hacer: 'y'.repeat(501) },
      null,
    ]) {
      const out = await tool.run(input);
      expect(out.isError).toBe(true);
    }
    expect(e.asked).toEqual([]);
  });

  it('an engine refusal answers cancelado with its reason at once and never holds the desk', async () => {
    const { tool, e, d, r } = setup({ '/handoffs': [() => json({ outcome: 'cancelado', reason: 'fuera de horario' })] });
    const out = answerOf(await tool.run({ motivo: '  Inicia sesión en Mercor  ', que_hacer: 'Que se vea tu perfil' }));
    expect(out).toEqual({ resultado: 'cancelado', motivo: 'fuera de horario', url: 'https://portal.example/login', titulo: 'Entrar' });
    expect(e.asked).toEqual([{ path: '/handoffs', body: { motivo: 'Inicia sesión en Mercor', que_hacer: 'Que se vea tu perfil' } }]);
    expect(d.calls).toEqual([]);
    expect(r.joined).toEqual([]);
  });

  it('opens, holds the desk, polls every 5 s with active only after an input, and answers hecho with the page', async () => {
    vi.useFakeTimers();
    const polls: Array<() => Response> = [
      () => json({ status: 'waiting', reason: null }),
      () => json({ status: 'live', reason: null }),
      () => json({ status: 'live', reason: null }),
      () => json({ status: 'done', reason: null }),
    ];
    const { tool, e, d, r, s, secrets } = setup({ '/handoffs': [() => json(OPENED)], '/handoffs/h1': polls });
    const answer = tool.run({ motivo: 'Inicia sesión en Mercor' });
    await settle();
    expect(d.calls).toEqual(['hold 30000']);
    expect(r.joined).toEqual([RELAY]);
    expect(secrets).toContain(RELAY.token);
    expect(e.asked.map((a) => a.path)).toEqual(['/handoffs']);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(e.asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(e.asked[1]).toEqual({ path: '/handoffs/h1', body: { active: false } });

    s.setInput(Date.now());
    await vi.advanceTimersByTimeAsync(5_000);
    expect(e.asked[2]).toEqual({ path: '/handoffs/h1', body: { active: true } });
    // No new input since that poll: not active.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(e.asked[3]).toEqual({ path: '/handoffs/h1', body: { active: false } });
    await vi.advanceTimersByTimeAsync(5_000);

    expect(answerOf(await answer)).toEqual({ resultado: 'hecho', url: 'https://portal.example/inicio', titulo: 'Tu cuenta' });
    expect(d.calls).toEqual(['hold 30000', 'release']);
    expect(s.stopped()).toBe(1);
    expect(r.closed()).toBe(1);
    // Ended by the person: nothing to close at the engine.
    expect(e.asked.map((a) => a.path)).not.toContain('/handoffs/h1/close');
  });

  it('cancelled with a reason answers cancelado and that motivo; expired answers caducado', async () => {
    const cancelled = setup({ '/handoffs': [() => json(OPENED)], '/handoffs/h1': [() => json({ status: 'cancelled', reason: 'no tengo la contraseña' })] }, 1);
    expect(answerOf(await cancelled.tool.run({ motivo: 'Inicia sesión' }))).toEqual({
      resultado: 'cancelado',
      motivo: 'no tengo la contraseña',
      url: 'https://portal.example/inicio',
      titulo: 'Tu cuenta',
    });
    expect(cancelled.d.calls).toEqual(['hold 30000', 'release']);

    const expired = setup({ '/handoffs': [() => json(OPENED)], '/handoffs/h1': [() => json({ status: 'expired', reason: null })] }, 1);
    expect(answerOf(await expired.tool.run({ motivo: 'Inicia sesión' }))).toEqual({ resultado: 'caducado', url: 'https://portal.example/inicio', titulo: 'Tu cuenta' });
    expect(expired.s.stopped()).toBe(1);
  });

  it('an end from the phone polls at once', async () => {
    vi.useFakeTimers();
    const { tool, e, r } = setup({ '/handoffs': [() => json(OPENED)], '/handoffs/h1': [() => json({ status: 'done', reason: null })] });
    const answer = tool.run({ motivo: 'Inicia sesión' });
    await settle();
    expect(e.asked).toHaveLength(1);
    r.emit('end');
    await settle();
    expect(e.asked.map((a) => a.path)).toEqual(['/handoffs', '/handoffs/h1']);
    expect(answerOf(await answer).resultado).toBe('hecho');
  });

  it('a second call while one is open answers cancelado «ya hay una petición abierta» without asking the engine', async () => {
    vi.useFakeTimers();
    const { tool, e } = setup({ '/handoffs': [() => json(OPENED)], '/handoffs/h1': [() => json({ status: 'live', reason: null })] });
    void tool.run({ motivo: 'Inicia sesión' });
    await settle();
    const second = answerOf(await tool.run({ motivo: 'Otra vez' }));
    expect(second).toEqual({ resultado: 'cancelado', motivo: 'ya hay una petición abierta', url: 'https://portal.example/login', titulo: 'Entrar' });
    expect(e.asked.map((a) => a.path)).toEqual(['/handoffs']);
    await tool.close();
  });

  it('closing the desk closes an open hand-off', async () => {
    vi.useFakeTimers();
    const { tool, e, d, s, r } = setup({
      '/handoffs': [() => json(OPENED)],
      '/handoffs/h1': [() => json({ status: 'live', reason: null })],
      '/handoffs/h1/close': [() => json({ ok: true })],
    });
    const answer = tool.run({ motivo: 'Inicia sesión' });
    await vi.advanceTimersByTimeAsync(5_000);
    await tool.close();
    expect(e.asked.map((a) => a.path)).toEqual(['/handoffs', '/handoffs/h1', '/handoffs/h1/close']);
    expect(s.stopped()).toBe(1);
    expect(r.closed()).toBe(1);
    expect(d.calls).toEqual(['hold 30000', 'release']);
    expect(answerOf(await answer)).toMatchObject({ resultado: 'caducado' });
    // Once closed, nothing opens again.
    expect(answerOf(await tool.run({ motivo: 'Otra' })).resultado).toBe('cancelado');
    expect(e.asked).toHaveLength(3);
    await tool.close();
  });

  it('a streamer that fails to stop still closes the hand-off and gives the tab back', async () => {
    vi.useFakeTimers();
    const e = engine({ '/handoffs': [() => json(OPENED)], '/handoffs/h1/close': [() => json({ ok: true })] });
    const d = fakeDesk();
    const errors: unknown[] = [];
    const failing = necesitoPersona({
      ask: e.ask,
      desk: d.desk,
      cdp: fakeCdp(),
      join: fakeRelay().join,
      stream: (async () => ({
        page: async () => ({ url: 'u', title: 't' }),
        lastInputAt: () => null,
        stop: async () => {
          throw new Error('Page.stopScreencast: no answer within 2000 ms');
        },
      })) as unknown as typeof startStreamer,
      onSecret: () => {},
      onError: (x) => errors.push(x),
    });
    const answer = failing.run({ motivo: 'Inicia sesión' });
    await settle();
    await failing.close();
    expect(e.asked.map((a) => a.path)).toEqual(['/handoffs', '/handoffs/h1/close']);
    expect(d.calls).toEqual(['hold 30000', 'release']);
    expect(String(errors[0])).toMatch(/Page\.stopScreencast/);
    expect(answerOf(await answer).resultado).toBe('caducado');
  });

  /** The tool, with a relay that cannot be joined (the person said «No puedo» first, or the network failed). */
  function unjoinable(answers: Record<string, Array<(body: Record<string, unknown>) => Response>>) {
    const e = engine(answers);
    const d = fakeDesk();
    const errors: unknown[] = [];
    const tool = necesitoPersona({
      ask: e.ask,
      desk: d.desk,
      cdp: fakeCdp(),
      join: (async () => {
        throw new Error('could not join the relay channel: CHANNEL_ERROR');
      }) as typeof joinRelay,
      stream: fakeStreamer().stream,
      onSecret: () => {},
      onError: (x) => errors.push(x),
    });
    return { tool, e, d, errors };
  }

  it('a relay that cannot be joined because the person already ended it answers how they ended it', async () => {
    const { tool, e, d, errors } = unjoinable({
      '/handoffs': [() => json(OPENED)],
      '/handoffs/h1': [() => json({ status: 'cancelled', reason: 'no tengo la contraseña' })],
    });
    expect(answerOf(await tool.run({ motivo: 'Inicia sesión' }))).toEqual({
      resultado: 'cancelado',
      motivo: 'no tengo la contraseña',
      url: 'https://portal.example/login',
      titulo: 'Entrar',
    });
    expect(e.asked).toEqual([
      { path: '/handoffs', body: { motivo: 'Inicia sesión' } },
      { path: '/handoffs/h1', body: { active: false } },
    ]);
    expect(d.calls).toEqual(['hold 30000', 'release']);
    expect(String(errors[0])).toMatch(/CHANNEL_ERROR/);
  });

  it('a relay that cannot be joined while the hand-off is still open closes it and answers cancelado, never a failure', async () => {
    const { tool, e, d } = unjoinable({
      '/handoffs': [() => json(OPENED)],
      '/handoffs/h1': [() => json({ status: 'waiting', reason: null })],
      '/handoffs/h1/close': [() => json({ ok: true })],
    });
    expect(answerOf(await tool.run({ motivo: 'Inicia sesión' }))).toEqual({
      resultado: 'cancelado',
      motivo: 'no se pudo abrir el navegador',
      url: 'https://portal.example/login',
      titulo: 'Entrar',
    });
    expect(e.asked.map((a) => a.path)).toEqual(['/handoffs', '/handoffs/h1', '/handoffs/h1/close']);
    expect(d.calls).toEqual(['hold 30000', 'release']);
  });

  it('a stream that cannot start, and a poll that fails after it, still close the hand-off and answer cancelado', async () => {
    const e = engine({
      '/handoffs': [() => json(OPENED)],
      '/handoffs/h1': [() => json({ error: 'boom' }, 500)],
      '/handoffs/h1/close': [() => json({ ok: true })],
    });
    const r = fakeRelay();
    const errors: unknown[] = [];
    const tool = necesitoPersona({
      ask: e.ask,
      desk: fakeDesk().desk,
      cdp: fakeCdp(),
      join: r.join,
      stream: (async () => {
        throw new Error('Page.startScreencast: no answer within 2000 ms');
      }) as unknown as typeof startStreamer,
      onSecret: () => {},
      onError: (x) => errors.push(x),
    });
    expect(answerOf(await tool.run({ motivo: 'Inicia sesión' }))).toMatchObject({ resultado: 'cancelado', motivo: 'no se pudo abrir el navegador' });
    expect(e.asked.map((a) => a.path)).toEqual(['/handoffs', '/handoffs/h1', '/handoffs/h1/close']);
    expect(r.closed()).toBe(1);
    expect(errors.map(String)).toEqual([expect.stringMatching(/startScreencast/), expect.stringMatching(/poll: 500/)]);
  });

  it('a tab that does not say its URL in time still gets the outcome to the agent', async () => {
    vi.useFakeTimers();
    const e = engine({ '/handoffs': [() => json(OPENED)], '/handoffs/h1': [() => json({ status: 'done', reason: null })] });
    const errors: unknown[] = [];
    const tool = necesitoPersona({
      ask: e.ask,
      desk: fakeDesk().desk,
      cdp: fakeCdp(),
      join: fakeRelay().join,
      stream: (async () => ({ page: () => new Promise(() => {}), lastInputAt: () => null, stop: async () => {} })) as unknown as typeof startStreamer,
      onSecret: () => {},
      onError: (x) => errors.push(x),
    });
    const answer = tool.run({ motivo: 'Inicia sesión' });
    await vi.advanceTimersByTimeAsync(5_000 + 2_000);
    expect(answerOf(await answer)).toEqual({ resultado: 'hecho', url: '', titulo: '' });
    expect(String(errors[0])).toMatch(/reading the tab/);
  });

  it('the run’s end gives up on a hand-off that does not wind down within 30 s', async () => {
    vi.useFakeTimers();
    const errors: unknown[] = [];
    const tool = necesitoPersona({
      ask: engine({ '/handoffs': [() => json(OPENED)] }).ask,
      desk: fakeDesk().desk,
      cdp: fakeCdp(),
      join: fakeRelay().join,
      // A Chromium that never answers: the stream never attaches.
      stream: (() => new Promise(() => {})) as unknown as typeof startStreamer,
      onSecret: () => {},
      onError: (x) => errors.push(x),
    });
    void tool.run({ motivo: 'Inicia sesión' });
    await settle();
    let closed = false;
    const closing = tool.close().then(() => (closed = true));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(String(errors[0])).toMatch(/closing the hand-off/);
  });

  it('prints nothing of the hand-off: no motivo, no relay token', async () => {
    const printed: string[] = [];
    const spies = (['log', 'error', 'warn', 'info'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void printed.push(a.map(String).join(' '))));
    try {
      const { tool } = setup({ '/handoffs': [() => json(OPENED)], '/handoffs/h1': [() => json({ status: 'done', reason: null })] }, 1);
      await tool.run({ motivo: 'Inicia sesión en Mercor' });
      expect(printed.filter((p) => p.includes(RELAY.token) || p.includes('Mercor'))).toEqual([]);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});
