import Anthropic from '@anthropic-ai/sdk';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import OpenAI from 'openai';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AiFailure, anthropicMaker, type Maker, openaiMaker } from '../src';

// What a long job needs of every maker and a chat reply does not: saying something more after an answer, a
// tool's pictures, and carrying a conversation on in another process. Each maker's own library against a local
// server that speaks its stream, so what goes over the wire is the library's, not a fake's. The chat's side is
// in apps/engine/test/{anthropic,openai,chatStore}.test.ts.

type Event = Record<string, unknown> & { type: string };

let server: Server;
let base: string;
let replies: Event[][];
let requests: Array<Record<string, any>>;

beforeEach(async () => {
  replies = [];
  requests = [];
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of replies.shift() ?? []) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

const options = { effort: 'high' as const, maxTokens: 1234 };
const picture = { mediaType: 'image/png' as const, data: 'cGl4' };
const tools = [{ name: 'mirar', description: 'd', input_schema: { type: 'object', properties: {} } }];

interface Side {
  maker(): Maker;
  said(text: string): Event[];
  calls(): Event[];
  cut(): Event[];
  /** Answers that break off in the middle. */
  broken: Event[][];
  /** The conversation a request carried. */
  turns(request: Record<string, any>): unknown[];
  asked: object;
  answered: (text: string) => unknown;
  result: unknown;
}

const anthropicAnswer = (block: Record<string, unknown>, delta: Record<string, unknown>, stop: string): Event[] => [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: block },
  { type: 'content_block_delta', index: 0, delta },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } },
  { type: 'message_stop' },
];
const anthropicText = (t: string, stop: string) => anthropicAnswer({ type: 'text', text: '' }, { type: 'text_delta', text: t }, stop);

const usage = { input_tokens: 10, output_tokens: 5, total_tokens: 15 };
const message = (t: string) => ({ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: t, annotations: [] }] });
const functionCall = { type: 'function_call', id: 'fc', call_id: 'c1', name: 'mirar', arguments: '{}', status: 'completed' };

const sides: Record<string, Side> = {
  Anthropic: {
    maker: () => anthropicMaker(new Anthropic({ apiKey: 'k', baseURL: base, maxRetries: 0 }), 'm', options),
    said: (t) => anthropicText(t, 'end_turn'),
    calls: () => anthropicAnswer({ type: 'tool_use', id: 'c1', name: 'mirar', input: {} }, { type: 'input_json_delta', partial_json: '{}' }, 'tool_use'),
    cut: () => anthropicText('a med', 'max_tokens'),
    broken: [[...anthropicText('a med', 'end_turn').slice(0, 3), { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }], anthropicText('a med', 'end_turn').slice(0, 3)],
    turns: (r) => r.messages,
    asked: { max_tokens: 1234, output_config: { effort: 'high' } },
    answered: (t) => expect.objectContaining({ role: 'assistant', content: [expect.objectContaining({ type: 'text', text: t })] }),
    result: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', is_error: false, content: [{ type: 'text', text: 'la página' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'cGl4' } }] }] },
  },
  OpenAI: {
    maker: () => openaiMaker(new OpenAI({ apiKey: 'k', baseURL: `${base}/v1`, maxRetries: 0 }), 'gpt-x', options),
    said: (t) => [{ type: 'response.completed', response: { output: [message(t)], usage } }],
    calls: () => [{ type: 'response.completed', response: { output: [functionCall], usage } }],
    cut: () => [{ type: 'response.incomplete', response: { output: [message('a med')], usage, incomplete_details: { reason: 'max_output_tokens' } } }],
    broken: [[{ type: 'response.output_text.delta', delta: 'a med' }, { type: 'error', code: 'server_error', message: 'x' }], [{ type: 'response.output_text.delta', delta: 'a med' }]],
    turns: (r) => r.input,
    asked: { max_output_tokens: 1234, reasoning: { effort: 'high' } },
    answered: (t) => message(t),
    result: { type: 'function_call_output', call_id: 'c1', output: [{ type: 'input_text', text: 'la página' }, { type: 'input_image', detail: 'auto', image_url: 'data:image/png;base64,cGl4' }] },
  },
};

describe.each(Object.entries(sides))('%s', (_name, side) => {
  const ask = (c: ReturnType<Maker['start']>) => c.ask({ onText: () => {}, onSpent: () => {} });
  const hola = { role: 'user' as const, content: 'hola' };

  it('asks with the effort and the room it was given', async () => {
    replies = [side.said('Hecho.')];
    expect(await ask(side.maker().start({ system: 's', messages: [hola], tools: [] }))).toMatchObject({ calls: [], cut: false, refused: false });
    expect(requests[0]).toMatchObject(side.asked);
  });

  it('remembers what it answered when it is told something more', async () => {
    replies = [side.said('Hecho.'), side.said('Vale.')];
    const c = side.maker().start({ system: 's', messages: [hola], tools: [] });
    await ask(c);
    c.say('repásalo');
    await ask(c);
    expect(side.turns(requests[1]!)).toEqual([hola, side.answered('Hecho.'), { role: 'user', content: 'repásalo' }]);
  });

  it('says an answer was cut, and leaves the half of it out', async () => {
    replies = [side.cut(), side.said('Vale.')];
    const c = side.maker().start({ system: 's', messages: [hola], tools: [] });
    expect(await ask(c)).toMatchObject({ cut: true, calls: [] });
    c.say('sigue');
    await ask(c);
    expect(side.turns(requests[1]!)).toEqual([hola, { role: 'user', content: 'sigue' }]);
  });

  it('tells an answer that broke off as a failure that may pass, and can be asked again', async () => {
    for (const broken of side.broken) {
      requests = [];
      replies = [broken, side.said('Vale.')];
      const c = side.maker().start({ system: 's', messages: [hola], tools: [] });
      const e = await ask(c).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(AiFailure);
      expect(e).toMatchObject({ kind: 'failed' });
      await ask(c);
      expect(side.turns(requests[1]!)).toEqual([hola]);
    }
  });

  it('carries on in another process, a tool’s picture included', async () => {
    replies = [side.calls(), side.said('Es un pino.')];
    const c = side.maker().start({ system: 's', messages: [hola], tools });
    const { calls } = await ask(c);
    expect(calls).toEqual([{ id: 'c1', name: 'mirar', input: {} }]);
    c.giveResults([{ id: 'c1', content: 'la página', isError: false, images: [picture] }]);
    const saved = JSON.parse(JSON.stringify(c.saved())) as unknown[];
    const later = side.maker().start({ system: 's', messages: [{ role: 'user', content: 'sigue' }], tools, saved });
    await ask(later);
    const turns = side.turns(requests[1]!);
    expect(turns).toHaveLength(4);
    expect(turns[0]).toEqual(hola);
    expect(turns.slice(2)).toEqual([side.result, { role: 'user', content: 'sigue' }]);
  });
});

it('Anthropic: an answer stopped by a full context was cut, not finished', async () => {
  replies = [anthropicText('a med', 'model_context_window_exceeded')];
  const c = sides.Anthropic!.maker().start({ system: 's', messages: [{ role: 'user', content: 'hola' }], tools: [] });
  expect(await c.ask({ onText: () => {}, onSpent: () => {} })).toMatchObject({ cut: true, calls: [] });
});
