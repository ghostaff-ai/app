import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import OpenAI from 'openai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failureKind, type ReplyUsage } from '../src/chat';
import { CHAT_OPTIONS, harnessWriter, MAX_TOOL_ROUNDS, OPENAI_CHAT_MODEL } from '../src/harness/loop';
import { openaiMaker } from '@ghostaff/harness';
import { type AgentTools, NO_TOOLS } from '../src/tools';

// OpenAI's own library against a local server that speaks the Responses API's stream, so what goes over the
// wire and how its errors come back are the library's, not a fake's.

type Event = Record<string, unknown> & { type: string };
type Reply = { status: number; body: unknown } | { events: Event[]; hang?: true };

const usage = { input_tokens: 1000, input_tokens_details: { cached_tokens: 600, cache_write_tokens: 100 }, output_tokens: 20, output_tokens_details: { reasoning_tokens: 5 }, total_tokens: 1020 };
const text = (delta: string): Event => ({ type: 'response.output_text.delta', delta });
const completed = (output: unknown[]): Event => ({ type: 'response.completed', response: { output, usage } });
const call = (name: string, args: string, id = 'c1') => ({ type: 'function_call', id: `fc_${id}`, call_id: id, name, arguments: args, status: 'completed' });
const said = (t: string) => ({ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: t, annotations: [] }] });

let server: Server;
let client: OpenAI;
let replies: Reply[];
let requests: Array<Record<string, any>>;

beforeEach(async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
  replies = [];
  requests = [];
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, auth: req.headers.authorization, ...JSON.parse(body) });
    const reply = replies.shift();
    if (!reply) return void res.writeHead(500).end();
    if ('status' in reply) return void res.writeHead(reply.status, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of reply.events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    if (!reply.hang) res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  client = new OpenAI({ apiKey: 'sk-test', baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, maxRetries: 0 });
});

afterEach(async () => {
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

function toolsNamed(names: string[], ran: Array<[string, unknown]>, outcome = { content: 'tres facturas', isError: false }): AgentTools {
  return {
    ...NO_TOOLS,
    specs: names.map((name) => ({ name, description: 'd', input_schema: { type: 'object' as const, properties: {} } })),
    run: async (name, input) => {
      ran.push([name, input]);
      return outcome;
    },
  };
}

async function reply(opts: { tools?: AgentTools; messages?: Parameters<ReturnType<typeof harnessWriter>>[0]['messages']; signal?: AbortSignal; onText?: () => void } = {}) {
  const got = { text: '', usage: null as ReplyUsage | null, error: null as unknown };
  await harnessWriter(openaiMaker(client, OPENAI_CHAT_MODEL, CHAT_OPTIONS))({
    system: 'sys',
    messages: opts.messages ?? [{ role: 'user', content: 'hola' }],
    tools: opts.tools ?? NO_TOOLS,
    onText: (t) => {
      got.text += t;
      opts.onText?.();
    },
    onTool: () => {},
    onUsage: (u) => (got.usage = u),
    ...(opts.signal ? { signal: opts.signal } : {}),
  }).catch((e: unknown) => (got.error = e));
  return got;
}

describe('a reply through OpenAI’s Responses API', () => {
  it('streams its text, keeps nothing at OpenAI, and counts cached tokens apart from the input', async () => {
    replies = [{ events: [text('Ho'), text('la.'), completed([said('Hola.')])] }];
    const got = await reply();
    expect(got).toMatchObject({ text: 'Hola.', error: null });
    expect(requests[0]).toMatchObject({ url: '/v1/responses', auth: 'Bearer sk-test', model: OPENAI_CHAT_MODEL, instructions: 'sys', store: false, stream: true, input: [{ role: 'user', content: 'hola' }] });
    expect(requests[0]).not.toHaveProperty('tools');
    expect(got.usage).toMatchObject({ model: OPENAI_CHAT_MODEL, tokens: { input: 300, output: 20, cacheRead: 600, cacheWrite: 100 } });
  });

  it('runs the tool it asks for and gives it back with its own reasoning, adding up both rounds', async () => {
    const reasoning = { type: 'reasoning', id: 'r1', summary: [], encrypted_content: 'xyz' };
    const asks = call('buscar', '{"q":"vencidas"}');
    replies = [{ events: [completed([reasoning, asks])] }, { events: [text('Hay tres.'), completed([said('Hay tres.')])] }];
    const ran: Array<[string, unknown]> = [];
    const got = await reply({ tools: toolsNamed(['buscar'], ran) });
    expect(got).toMatchObject({ text: 'Hay tres.', error: null });
    expect(ran).toEqual([['buscar', { q: 'vencidas' }]]);
    expect(requests[0]?.tools).toEqual([{ type: 'function', name: 'buscar', description: 'd', parameters: { type: 'object', properties: {} }, strict: false }]);
    expect(requests[0]?.include).toEqual(['reasoning.encrypted_content']);
    expect(requests[1]?.input).toEqual([{ role: 'user', content: 'hola' }, reasoning, asks, { type: 'function_call_output', call_id: 'c1', output: 'tres facturas' }]);
    expect(got.usage?.tokens.output).toBe(40);
  });

  it('tells the model a tool failed', async () => {
    replies = [{ events: [completed([call('buscar', '')])] }, { events: [completed([said('')])] }];
    await reply({ tools: toolsNamed(['buscar'], [], { content: 'sin permiso', isError: true }) });
    expect(requests[1]?.input.at(-1)).toMatchObject({ output: 'Error: sin permiso' });
  });

  it('does not run a tool whose input cannot be read, and says so to the model', async () => {
    replies = [{ events: [completed([call('buscar', '{"q":')])] }, { events: [completed([said('')])] }];
    const ran: Array<[string, unknown]> = [];
    await reply({ tools: toolsNamed(['buscar'], ran) });
    expect(ran).toEqual([]);
    expect(requests[1]?.input.at(-1).output).toContain('JSON');
  });

  it('cuts names longer than OpenAI takes, two alike never meet, and runs the one it meant', async () => {
    const [a, b] = [`${'x'.repeat(70)}_a`, `${'x'.repeat(70)}_b`];
    const ran: Array<[string, unknown]> = [];
    const tools = toolsNamed([a, b], ran);
    replies = [{ events: [completed([said('')])] }];
    await reply({ tools });
    const names = requests[0]?.tools.map((t: { name: string }) => t.name) as string[];
    expect(names.every((n) => n.length <= 64)).toBe(true);
    expect(new Set(names).size).toBe(2);
    replies = [{ events: [completed([call(names[1]!, '{}')])] }, { events: [completed([said('')])] }];
    await reply({ tools });
    expect(ran).toEqual([[b, {}]]);
  });

  it('sends photos and PDFs before the text', async () => {
    replies = [{ events: [completed([said('')])] }];
    await reply({
      messages: [{ role: 'user', content: 'mira', images: [{ mediaType: 'image/jpeg', data: 'AAAA' }], documents: [{ mediaType: 'application/pdf', data: 'JVBE', name: 'factura.pdf' }] }],
    });
    expect(requests[0]?.input[0].content).toEqual([
      { type: 'input_image', detail: 'auto', image_url: 'data:image/jpeg;base64,AAAA' },
      { type: 'input_file', filename: 'factura.pdf', file_data: 'data:application/pdf;base64,JVBE' },
      { type: 'input_text', text: 'mira' },
    ]);
  });

  it('stops at the limit of rounds and says so', async () => {
    replies = Array.from({ length: MAX_TOOL_ROUNDS + 1 }, (_, i) => ({ events: [completed([call('buscar', '{}', `c${i}`)])] }));
    const ran: Array<[string, unknown]> = [];
    const got = await reply({ tools: toolsNamed(['buscar'], ran) });
    expect(ran).toHaveLength(MAX_TOOL_ROUNDS);
    expect(got.text).toContain('límite de pasos');
  });

  it('runs nothing from an answer cut short', async () => {
    replies = [{ events: [text('Voy'), { type: 'response.incomplete', response: { output: [call('buscar', '{}')], usage, incomplete_details: { reason: 'max_output_tokens' } } }] }];
    const ran: Array<[string, unknown]> = [];
    const got = await reply({ tools: toolsNamed(['buscar'], ran) });
    expect(ran).toEqual([]);
    expect(got).toMatchObject({ text: 'Voy', error: null, usage: { tokens: { output: 20 } } });
  });

  it('says it cannot when the model refuses', async () => {
    replies = [{ events: [{ type: 'response.refusal.delta', delta: 'I can’t' }, completed([said('')])] }];
    expect((await reply()).text).toContain('Esto no puedo hacerlo.');
  });

  it('stopped, cancels the request and runs no tool', async () => {
    const stop = new AbortController();
    replies = [{ events: [text('Miro')], hang: true }];
    const ran: Array<[string, unknown]> = [];
    const got = await reply({ tools: toolsNamed(['buscar'], ran), signal: stop.signal, onText: () => stop.abort() });
    expect(got.error).toBeTruthy();
    expect(got.usage).not.toBeNull();
    expect(requests).toHaveLength(1);
    expect(ran).toEqual([]);
  });

  const errors: Array<[string, Reply, string]> = [
    ['a key OpenAI refuses', { status: 401, body: { error: { code: 'invalid_api_key', message: 'no' } } }, 'refused'],
    ['a key with no credit left', { status: 429, body: { error: { code: 'insufficient_quota', message: 'no' } } }, 'refused'],
    ['too many requests', { status: 429, body: { error: { code: 'rate_limit_exceeded', message: 'no' } } }, 'limited'],
    ['no credit, said in the middle of the answer', { events: [{ type: 'error', code: 'insufficient_quota', message: 'no', param: null }] }, 'refused'],
    ['a limit that fails the answer', { events: [{ type: 'response.failed', response: { error: { code: 'rate_limit_exceeded', message: 'no' } } }] }, 'limited'],
    ['an answer that breaks off', { events: [text('Ho')] }, 'failed'],
  ];
  it.each(errors)('%s', async (_name, broken, kind) => {
    replies = [broken];
    const got = await reply();
    expect(got.error).toBeTruthy();
    expect(failureKind(got.error)).toBe(kind);
  });
});
