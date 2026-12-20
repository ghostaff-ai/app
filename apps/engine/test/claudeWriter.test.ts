import { existsSync, readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { describe, expect, it } from 'vitest';
import { AiFailure, type Writer } from '../src/chat';
import { type PrintRunner, Slots } from '../src/claudeCode';
import { costOf, orderAccounts } from '../src/chatStore';
import { claudeArgs, subscriptionWriter, transcript } from '../src/claudeWriter';
import { type AgentTools, NO_TOOLS } from '../src/tools';

const TOKEN = `sk-ant-oat01-${'t'.repeat(90)}`;
const delta = (text: string) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } });
const result = (isError = false) => JSON.stringify({ type: 'result', subtype: 'success', is_error: isError, ...(isError ? { api_error_status: 401, result: 'Failed to authenticate.' } : {}) });

function fakeRunner(lines: string[], exit = 0) {
  const calls: { args: string[]; token: string; stdin: string; home: string }[] = [];
  let killed = 0;
  const run: PrintRunner = (args, opts) => {
    calls.push({ args, ...opts });
    return {
      lines: (async function* () {
        yield* lines;
      })(),
      done: Promise.resolve(exit),
      kill: async () => void killed++,
    };
  };
  return { run, calls, killed: () => killed };
}

/** A runner that, while «Claude Code» runs, does what `during` says (as Claude Code would call a tool), then answers. */
function toolRunner(during: (opts: { home: string }) => Promise<void>, answer = [delta('Tienes el dentista.'), result()]) {
  const calls: { args: string[]; home: string }[] = [];
  const run: PrintRunner = (args, opts) => {
    calls.push({ args, home: opts.home });
    let failed = false;
    return {
      lines: (async function* () {
        await during({ home: opts.home }).catch((e) => {
          failed = true;
          throw e;
        });
        yield* answer;
      })(),
      done: Promise.resolve(failed ? 1 : 0),
      kill: async () => {},
    };
  };
  return { run, calls };
}

/** Connects as Claude Code would, from the config the writer left in its HOME. */
async function mcpClientFrom(home: string) {
  const config = JSON.parse(await readFile(join(home, 'mcp.json'), 'utf8')).mcpServers.ghostaff;
  expect(config.type).toBe('http');
  const client = new Client({ name: 'claude-code', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(config.url), { requestInit: { headers: config.headers } }));
  return client;
}

const ask = async (write: Writer, tools = NO_TOOLS) => {
  let text = '';
  await write({
    system: 'Eres Legal.',
    messages: [{ role: 'user', content: 'Ana: hola' }],
    tools,
    onText: (t) => (text += t),
    onTool: () => {},
  });
  return text;
};

describe('an agent answering on the Claude subscription', () => {
  it('runs the unmodified Claude Code with no tools, the token in its environment, and streams its text', async () => {
    const r = fakeRunner([JSON.stringify({ type: 'system', subtype: 'init' }), delta('Hola, '), delta('Ana.'), 'not json', result()]);
    expect(await ask(subscriptionWriter(TOKEN, r.run, 'claude-opus-5-5'))).toBe('Hola, Ana.');
    const [call] = r.calls;
    expect(call?.token).toBe(TOKEN);
    expect(call?.stdin).toBe('Ana: hola');
    expect(call?.args.slice(0, 7)).toEqual(['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--model', 'claude-opus-5-5']);
    expect(call?.args[call.args.indexOf('--system-prompt') + 1]).toBe('Eres Legal.');
    expect(call?.args[call.args.indexOf('--tools') + 1]).toBe('');
    expect(call?.args).toContain('--strict-mcp-config');
    expect(call?.args.join(' ')).not.toContain(TOKEN);
    expect(r.killed()).toBe(1);
  });

  it("gives Claude Code the organisation's tools through a local MCP server", async () => {
    const log: string[] = [];
    const tools: AgentTools = {
      ...NO_TOOLS,
      specs: [{ name: 'calendar_list', description: 'Lista eventos.', input_schema: { type: 'object', properties: {} } }],
      run: async (name, input) => {
        log.push(`run ${name} ${JSON.stringify(input)}`);
        return { content: 'lunes: dentista', isError: false };
      },
    };
    const r = toolRunner(async ({ home }) => {
      const client = await mcpClientFrom(home);
      const out = await client.callTool({ name: 'calendar_list', arguments: { days: 7 } });
      expect(out.content).toEqual([{ type: 'text', text: 'lunes: dentista' }]);
    });
    let text = '';
    await subscriptionWriter(TOKEN, r.run, 'm')({
      system: 'Eres Legal.',
      messages: [{ role: 'user', content: 'Ana: ¿qué tengo?' }],
      tools,
      onText: (t) => (text += t),
      onTool: (name) => log.push(`step ${name}`),
    });
    expect(text).toBe('Tienes el dentista.');
    expect(log).toEqual(['step calendar_list', 'run calendar_list {"days":7}']);
    const [call] = r.calls;
    const args = call?.args ?? [];
    expect(args[args.indexOf('--mcp-config') + 1]).toBe(join(call?.home ?? '', 'mcp.json'));
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('mcp__ghostaff');
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(args[args.indexOf('--system-prompt') + 1]).toBe('Eres Legal.');
    expect(args.join(' ')).not.toMatch(/[0-9a-f]{64}/);
  });

  it('starts no server when the organisation has no tools', async () => {
    const seen: string[] = [];
    const r = toolRunner(async ({ home }) => {
      seen.push(...(await readdir(home)));
    });
    await ask(subscriptionWriter(TOKEN, r.run, 'm'));
    expect(r.calls[0]?.args).not.toContain('--mcp-config');
    expect(seen).not.toContain('mcp.json');
  });

  it('closes the server and removes its HOME when Claude Code cannot even start', async () => {
    let home = '';
    let url = '';
    const run: PrintRunner = (_args, opts) => {
      home = opts.home;
      url = JSON.parse(readFileSync(join(home, 'mcp.json'), 'utf8')).mcpServers.ghostaff.url;
      throw new Error('spawn E2BIG');
    };
    const tools = { ...NO_TOOLS, specs: [{ name: 'calendar_list', description: 'd', input_schema: { type: 'object' as const, properties: {} } }] };
    await expect(ask(subscriptionWriter(TOKEN, run, 'm'), tools)).rejects.toThrow('E2BIG');
    expect(existsSync(home)).toBe(false);
    await expect(fetch(url, { method: 'POST' })).rejects.toThrow();
  });

  it('closes the server when Claude Code fails', async () => {
    let url = '';
    const r = toolRunner(async ({ home }) => {
      url = JSON.parse(await readFile(join(home, 'mcp.json'), 'utf8')).mcpServers.ghostaff.url;
    }, [result(true)]);
    const tools = { ...NO_TOOLS, specs: [{ name: 'calendar_list', description: 'd', input_schema: { type: 'object' as const, properties: {} } }] };
    await expect(ask(subscriptionWriter(TOKEN, r.run, 'm'), tools)).rejects.toThrow('claude code failed');
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:/);
    await expect(fetch(url, { method: 'POST' })).rejects.toThrow();
  });

  it('fails when Claude Code reports an error, without its text in the error', async () => {
    const r = fakeRunner([result(true)], 1);
    await expect(ask(subscriptionWriter(TOKEN, r.run, 'm'))).rejects.toThrow('claude code failed (401)');
  });

  it('fails when Claude Code ends without an answer', async () => {
    const r = fakeRunner([], 1);
    await expect(ask(subscriptionWriter(TOKEN, r.run, 'm'))).rejects.toThrow(/without an answer/);
  });

  it('stopped mid-answer (stop_reply), kills Claude Code at once and ends without its usage', async () => {
    const stop = new AbortController();
    let killed = 0;
    let release: () => void = () => {};
    const run: PrintRunner = () => ({
      lines: (async function* () {
        yield delta('Empiezo');
        // Claude Code goes on until it is killed: then its output ends.
        if (!killed) await new Promise<void>((r) => (release = r));
      })(),
      done: Promise.resolve(143),
      kill: async () => {
        killed++;
        release();
      },
    });
    let text = '';
    let used = false;
    const writing = subscriptionWriter(TOKEN, run, 'm')({
      system: 's',
      messages: [{ role: 'user', content: 'Ana: hola' }],
      tools: NO_TOOLS,
      onText: (t) => {
        text += t;
        stop.abort();
      },
      onTool: () => {},
      onUsage: () => (used = true),
      signal: stop.signal,
    });
    await expect(writing).rejects.toThrow();
    expect(text).toBe('Empiezo');
    expect(killed).toBeGreaterThanOrEqual(1);
    expect(used).toBe(false);
  });

  it('already stopped before it starts: Claude Code never runs', async () => {
    const r = fakeRunner([delta('Hola'), result()]);
    const stop = new AbortController();
    stop.abort();
    await expect(
      subscriptionWriter(TOKEN, r.run, 'm')({ system: 's', messages: [{ role: 'user', content: 'hola' }], tools: NO_TOOLS, onText: () => {}, onTool: () => {}, signal: stop.signal }),
    ).rejects.toThrow();
    expect(r.calls).toHaveLength(0);
  });

  it('stopped while waiting for a Claude Code slot: gives up the wait at once and leaves the queue', async () => {
    const slots = new Slots(1);
    const held = slots.tryTake()!;
    const stop = new AbortController();
    const waiting = slots.take(60_000, stop.signal);
    stop.abort();
    await expect(waiting).rejects.toBeTruthy();
    held();
    // The slot is free for the next, not handed to the reply that gave up.
    expect(slots.tryTake()).not.toBeNull();
  });

  it('claudeArgs with a photo allows Read and nothing else', () => {
    const photo = '/tmp/claude-x/photo-1.jpg';
    const args = claudeArgs('m', 'Eres la guía.', '/tmp/claude-x/mcp.json', [photo]);
    expect(args[args.indexOf('--tools') + 1]).toBe('Read');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe(`mcp__ghostaff,Read(/${photo})`);
    expect(args.filter((a) => a === '--tools' || a === '--allowedTools')).toHaveLength(2);
    const without = claudeArgs('m', 'Eres la guía.', '/tmp/claude-x/mcp.json');
    expect(without[without.indexOf('--tools') + 1]).toBe('');
    expect(without[without.indexOf('--allowedTools') + 1]).toBe('mcp__ghostaff');
  });

  it("gives Claude Code the person's photo as a file in its HOME, named in the prompt, and removes it after", async () => {
    let seen: { files: string[]; photo: Buffer | null } = { files: [], photo: null };
    const r = toolRunner(async ({ home }) => {
      const files = await readdir(join(home, 'files'));
      const name = files.find((f) => f.endsWith('.jpg'));
      seen = { files, photo: name ? await readFile(join(home, 'files', name)) : null };
    });
    const data = Buffer.from('a jpeg, honest').toString('base64');
    await subscriptionWriter(TOKEN, r.run, 'm')({
      system: 'Eres la guía.',
      messages: [
        { role: 'user', content: 'La guía hasta ahora.' },
        { role: 'assistant', content: 'show_step {}' },
        { role: 'user', content: 'Corrígelo.', images: [{ mediaType: 'image/jpeg', data }] },
      ],
      tools: NO_TOOLS,
      onText: () => {},
      onTool: () => {},
    });
    const [call] = r.calls;
    const home = call?.home ?? '';
    const photoPath = join(home, 'files', seen.files.find((f) => f.endsWith('.jpg')) ?? 'missing');
    expect(seen.photo?.toString()).toBe('a jpeg, honest');
    expect(call?.args[call.args.indexOf('--tools') + 1]).toBe('Read');
    expect(call?.args[call.args.indexOf('--allowedTools') + 1]).toBe(`Read(/${photoPath})`);
    expect(r.calls[0]?.args).not.toContain('--mcp-config');
    expect(existsSync(home)).toBe(false);
  });

  it('runs Claude Code with a photo in a working folder that holds only the photo, away from mcp.json', async () => {
    let seen: { cwd: string; files: string[] } = { cwd: '', files: [] };
    const calls: { args: string[]; home: string; cwd?: string }[] = [];
    const run: PrintRunner = (args, opts) => {
      calls.push({ args, home: opts.home, cwd: opts.cwd });
      return {
        lines: (async function* () {
          seen = { cwd: opts.cwd ?? '', files: await readdir(opts.cwd ?? opts.home) };
          yield result();
        })(),
        done: Promise.resolve(0),
        kill: async () => {},
      };
    };
    const tools = { ...NO_TOOLS, specs: [{ name: 'show_step', description: 'd', input_schema: { type: 'object' as const, properties: {} } }] };
    await subscriptionWriter(TOKEN, run, 'm')({
      system: 'Eres la guía.',
      messages: [{ role: 'user', content: 'Mira.', images: [{ mediaType: 'image/jpeg', data: 'AAAA' }] }],
      tools,
      onText: () => {},
      onTool: () => {},
    });
    const [call] = calls;
    const args = call?.args ?? [];
    const mcpPath = args[args.indexOf('--mcp-config') + 1] ?? '';
    expect(seen.cwd).not.toBe('');
    expect(seen.cwd).not.toBe(call?.home);
    expect(seen.files).toEqual(['photo-1.jpg']);
    expect(mcpPath.startsWith(seen.cwd)).toBe(false);
    expect(args[args.indexOf('--allowedTools') + 1]).toBe(`mcp__ghostaff,Read(/${join(seen.cwd, 'photo-1.jpg')})`);
  });

  it('keeps HOME as the working folder when there is no photo', async () => {
    const r = toolRunner(async () => {});
    await ask(subscriptionWriter(TOKEN, r.run, 'm'));
    const cwds: (string | undefined)[] = [];
    const run: PrintRunner = (args, opts) => {
      cwds.push(opts.cwd);
      return r.run(args, opts);
    };
    await ask(subscriptionWriter(TOKEN, run, 'm'));
    expect(cwds).toEqual([undefined]);
  });

  it('names the photo file in the prompt, on the turn that carries it', () => {
    const t = transcript([{ role: 'user', content: 'Mira.', images: [{ mediaType: 'image/jpeg', data: 'x' }] }], ['/h/photo-1.jpg']);
    expect(t).toContain('Mira.');
    expect(t).toContain('/h/photo-1.jpg');
    expect(t).toMatch(/Read/);
  });

  it('names each PDF file in the prompt with the name it was sent as, after the photos', () => {
    const t = transcript(
      [
        {
          role: 'user',
          content: 'Mira.',
          images: [{ mediaType: 'image/jpeg', data: 'x' }],
          documents: [{ mediaType: 'application/pdf', data: 'y', name: 'factura.pdf' }],
        },
      ],
      ['/h/photo-1.jpg', '/h/document-1.pdf'],
    );
    expect(t).toContain('«/h/photo-1.jpg»');
    expect(t).toContain('«/h/document-1.pdf» (factura.pdf)');
    expect(t.indexOf('photo-1.jpg')).toBeLessThan(t.indexOf('document-1.pdf'));
  });

  it("gives Claude Code the person's PDF as a file beside the photo, readable and nothing else", async () => {
    let seen: { cwd: string; files: string[]; pdf: string } = { cwd: '', files: [], pdf: '' };
    const calls: { args: string[]; stdin: string }[] = [];
    const run: PrintRunner = (args, opts) => {
      calls.push({ args, stdin: opts.stdin });
      return {
        lines: (async function* () {
          const cwd = opts.cwd ?? '';
          seen = { cwd, files: (await readdir(cwd)).sort(), pdf: (await readFile(join(cwd, 'document-1.pdf'))).toString() };
          yield result();
        })(),
        done: Promise.resolve(0),
        kill: async () => {},
      };
    };
    await subscriptionWriter(TOKEN, run, 'm')({
      system: 'Eres Dirección.',
      messages: [
        {
          role: 'user',
          content: 'Ana: la factura',
          images: [{ mediaType: 'image/jpeg', data: 'AAAA' }],
          documents: [{ mediaType: 'application/pdf', data: Buffer.from('%PDF-1.4 honest').toString('base64'), name: 'factura.pdf' }],
        },
      ],
      tools: NO_TOOLS,
      onText: () => {},
      onTool: () => {},
    });
    const [call] = calls;
    expect(seen.files).toEqual(['document-1.pdf', 'photo-1.jpg']);
    expect(seen.pdf).toBe('%PDF-1.4 honest');
    expect(call?.args[call.args.indexOf('--allowedTools') + 1]).toBe(`Read(/${join(seen.cwd, 'photo-1.jpg')}),Read(/${join(seen.cwd, 'document-1.pdf')})`);
    expect(call?.stdin).toContain(`«${join(seen.cwd, 'document-1.pdf')}» (factura.pdf)`);
  });

  it('gives the conversation as one signed transcript', () => {
    const t = transcript([
      { role: 'user', content: 'Ana: ¿qué tal?' },
      { role: 'assistant', content: 'Bien.' },
      { role: 'user', content: 'Bea: ¿y el contrato?' },
    ]);
    expect(t).toContain('Ana: ¿qué tal?\n\nTú: Bien.\n\nBea: ¿y el contrato?');
    expect(t).toMatch(/Contesta ahora al último mensaje/);
  });
});

describe('what the subscription used and how close it is to its limits', () => {
  const limitLine = (fiveHour: number, sevenDay: number, status = 'allowed') =>
    JSON.stringify({
      type: 'rate_limit_event',
      rate_limit_info: {
        status,
        rateLimitType: 'seven_day',
        unifiedWindows: {
          five_hour: { utilization: fiveHour, resetsAt: 1795363200, status: 'allowed' },
          seven_day: { utilization: sevenDay, resetsAt: 1795582800, status },
        },
      },
    });

  it('reports the tokens of the result and the last limits Claude Code gave', async () => {
    const r = fakeRunner([
      limitLine(0.1, 0.5),
      delta('Hola.'),
      limitLine(0.2, 0.6),
      JSON.stringify({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 3, output_tokens: 40, cache_read_input_tokens: 900, cache_creation_input_tokens: 100 } }),
    ]);
    const seen: unknown[] = [];
    await subscriptionWriter(TOKEN, r.run, 'claude-opus-5-5')({
      system: 's',
      messages: [{ role: 'user', content: 'hola' }],
      tools: NO_TOOLS,
      onText: () => {},
      onTool: () => {},
      onUsage: (u) => seen.push(u),
    });
    expect(seen).toEqual([
      {
        model: 'claude-opus-5-5',
        effort: 'low',
        tokens: { input: 3, output: 40, cacheRead: 900, cacheWrite: 100 },
        limits: expect.objectContaining({
          fiveHour: { utilization: 0.2, resetsAt: '2026-11-22T16:00:00.000Z', status: 'allowed' },
          sevenDay: { utilization: 0.6, resetsAt: '2026-11-25T05:00:00.000Z', status: 'allowed' },
        }),
      },
    ]);
  });

  it('a refusal at the limit is `limited`, with the limits on the failure', async () => {
    const r = fakeRunner([limitLine(0.3, 1, 'rejected'), JSON.stringify({ type: 'result', is_error: true, api_error_status: 429 })], 1);
    const failure = await ask(subscriptionWriter(TOKEN, r.run, 'm')).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AiFailure);
    expect(failure).toMatchObject({ kind: 'limited', limits: { sevenDay: { status: 'rejected' } } });
  });

  it('a sign-in Anthropic no longer accepts is `refused`', async () => {
    const r = fakeRunner([result(true)], 1);
    await expect(ask(subscriptionWriter(TOKEN, r.run, 'm'))).rejects.toMatchObject({ kind: 'refused' });
  });

  it('every slot busy: fails at once when told to (another account answers), else waits its turn', async () => {
    const slots = new Slots(1);
    const busy = slots.tryTake();
    const r = fakeRunner([delta('Suscripción'), result()]);
    await expect(ask(subscriptionWriter(TOKEN, r.run, 'm', { slots, busyFails: true }))).rejects.toMatchObject({ kind: 'busy' });
    const answer = ask(subscriptionWriter(TOKEN, r.run, 'm', { slots }));
    await new Promise((res) => setTimeout(res, 20));
    expect(r.calls).toHaveLength(0);
    busy?.();
    expect(await answer).toBe('Suscripción');
    expect(slots.tryTake()).not.toBeNull();
  });
});

describe("the order the organisation's AI accounts are tried in", () => {
  const now = new Date('2026-11-22T12:00:00Z');
  const row = (id: string, provider: string, limits: unknown = {}, settings: Record<string, string> = {}) => ({ id, provider, settings, limits });

  it('the owner’s, leaving out what the engine cannot run', () => {
    const rows = [row('k', 'anthropic'), row('o', 'openai'), row('s', 'claude'), row('v', 'vertex', {}, { project: 'p', region: 'europe-west1' }), row('x', 'vertex')];
    expect(orderAccounts(rows, now)).toEqual([
      { id: 'k', provider: 'anthropic' },
      { id: 'o', provider: 'openai' },
      { id: 's', provider: 'claude' },
      { id: 'v', provider: 'vertex', project: 'p', region: 'europe-west1' },
    ]);
  });

  it('a subscription at a limit that has not reset goes last; once reset, back in its place', () => {
    const limited = { seven_day: { utilization: 1, resets_at: '2026-11-23T00:00:00Z', status: 'rejected' } };
    const rows = [row('s1', 'claude', limited), row('s2', 'claude'), row('k', 'anthropic')];
    expect(orderAccounts(rows, now).map((a) => a.id)).toEqual(['s2', 'k', 's1']);
    expect(orderAccounts(rows, new Date('2026-11-23T01:00:00Z')).map((a) => a.id)).toEqual(['s1', 's2', 'k']);
  });

  it('an account Anthropic refused lately goes after the ones at a limit, marked; an hour on, back in its place', () => {
    const limited = { seven_day: { utilization: 1, resets_at: '2026-11-23T00:00:00Z', status: 'rejected' } };
    const refused = { ...row('s1', 'claude'), status_reason: 'refused', checked_at: '2026-11-22T11:30:00Z' };
    const rows = [refused, row('s2', 'claude', limited), row('s3', 'claude')];
    expect(orderAccounts(rows, now)).toEqual([
      { id: 's3', provider: 'claude' },
      { id: 's2', provider: 'claude', limited: true },
      { id: 's1', provider: 'claude', refused: true },
    ]);
    expect(orderAccounts(rows, new Date('2026-11-22T12:31:00Z')).map((a) => a.id)).toEqual(['s1', 's3', 's2']);
    // Failing for another reason, or long ago: in its place.
    expect(orderAccounts([{ ...refused, status_reason: 'failed' }, row('s3', 'claude')], now).map((a) => a.id)).toEqual(['s1', 's3']);
  });

  describe('with the subscription with the most use left first (most_left)', () => {
    const week = (utilization: number, resets_at: string, status = 'allowed') => ({ seven_day: { utilization, resets_at, status } });

    it('puts first the subscription with the most of its week to lose at its reset, then keys and Google Cloud in the owner’s order', () => {
      const rows = [
        row('s0', 'claude', week(1, '2026-11-25T12:00:00Z')), // nothing left → 0
        row('k', 'anthropic'),
        row('s1', 'claude', week(0.9, '2026-11-20T12:00:00Z')), // reset passed: a fresh week, 5 days to go → 1/120
        row('v', 'vertex', {}, { project: 'p', region: 'europe-west1' }),
        row('s2', 'claude', week(0.5, '2026-11-23T12:00:00Z')), // half left, 24 h → 1/48
        row('s3', 'claude', week(0.9, '2026-11-22T14:00:00Z')), // a tenth left, 2 h → 1/20
      ];
      expect(orderAccounts(rows, now, 'most_left').map((a) => a.id)).toEqual(['s3', 's2', 's1', 's0', 'k', 'v']);
      expect(orderAccounts(rows, now, 'order').map((a) => a.id)).toEqual(['s0', 'k', 's1', 'v', 's2', 's3']);
    });

    it('puts before every subscription the keys the owner lists above them all, until Anthropic refuses one', () => {
      const k = row('k', 'anthropic');
      const rest = [row('v', 'vertex', {}, { project: 'p', region: 'europe-west1' }), row('s1', 'claude'), row('k2', 'anthropic'), row('s2', 'claude', week(0.9, '2026-11-22T14:00:00Z'))];
      expect(orderAccounts([k, ...rest], now, 'most_left').map((a) => a.id)).toEqual(['k', 'v', 's2', 's1', 'k2']);
      const spent = { ...k, status_reason: 'refused', checked_at: '2026-11-22T11:30:00Z' };
      expect(orderAccounts([spent, ...rest], now, 'most_left').map((a) => a.id)).toEqual(['v', 's2', 's1', 'k2', 'k']);
    });

    it('keeps the owner’s order on a tie, and counts a subscription never read as a whole week to go', () => {
      const rows = [row('s1', 'claude'), row('s2', 'claude'), row('s3', 'claude', week(0, '2026-11-29T12:00:00Z'))];
      expect(orderAccounts(rows, now, 'most_left').map((a) => a.id)).toEqual(['s1', 's2', 's3']);
    });

    it('still puts one at a limit that has not reset after the others, keys included; a passed 5-hour reset is no limit', () => {
      const atFive = (resets_at: string) => ({ ...week(0, '2026-11-22T13:00:00Z'), five_hour: { utilization: 1, resets_at, status: 'rejected' } });
      const rows = [row('s1', 'claude', atFive('2026-11-22T14:00:00Z')), row('k', 'anthropic'), row('s2', 'claude', week(0.5, '2026-11-25T12:00:00Z'))];
      expect(orderAccounts(rows, now, 'most_left').map((a) => a.id)).toEqual(['s2', 'k', 's1']);
      const reset = [row('s1', 'claude', atFive('2026-11-22T11:00:00Z')), row('k', 'anthropic'), row('s2', 'claude', week(0.5, '2026-11-25T12:00:00Z'))];
      expect(orderAccounts(reset, now, 'most_left').map((a) => a.id)).toEqual(['s1', 's2', 'k']);
    });
    it('puts a key with a monthly credit before the subscriptions while it is behind its month’s pace, and after them once on pace or spent', () => {
      // now is 2026-11-22 12:00 UTC; this credit renewed on 2026-11-07 12:00 and renews on 2026-12-07 12:00: half its month gone.
      const credit = (usedUsd: number) => ({ ...row('k', 'anthropic'), credit: { usd: 200, renewsAt: '2026-11-07T12:00:00Z', usedUsd } });
      const subs = [row('s1', 'claude', week(0.9, '2026-11-22T14:00:00Z'))];
      expect(orderAccounts([...subs, credit(40)], now, 'most_left')).toEqual([
        { id: 'k', provider: 'anthropic', credit: { usd: 200, renewsAt: '2026-11-07T12:00:00Z', usedUsd: 40 } },
        { id: 's1', provider: 'claude' },
      ]);
      expect(orderAccounts([...subs, credit(120)], now, 'most_left').map((a) => a.id)).toEqual(['s1', 'k']);
      expect(orderAccounts([...subs, credit(200)], now, 'most_left').map((a) => a.id)).toEqual(['s1', 'k']);
      // The furthest behind first; a key without a credit still after the subscriptions; the owner's order untouched.
      const other = { ...row('k2', 'anthropic'), credit: { usd: 100, renewsAt: '2026-11-07T12:00:00Z', usedUsd: 0 } };
      expect(orderAccounts([row('k0', 'anthropic'), ...subs, credit(40), other], now, 'most_left').map((a) => a.id)).toEqual(['k0', 'k2', 'k', 's1']);
      expect(orderAccounts([...subs, row('k0', 'anthropic'), credit(40)], now, 'most_left').map((a) => a.id)).toEqual(['k', 's1', 'k0']);
      expect(orderAccounts([...subs, credit(40)], now, 'order').map((a) => a.id)).toEqual(['s1', 'k']);
    });
  });

  it('a subscription costs nothing per token; a key or Google Cloud at list price', () => {
    const t = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 };
    expect(costOf({ id: 's', provider: 'claude' }, 'claude-opus-5-5', t)).toBeNull();
    expect(costOf({ id: 'k', provider: 'anthropic' }, 'claude-opus-5-5', t)).toBe(4);
  });
});
