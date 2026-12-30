import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MCP_SERVER_NAME, serveAccountTools } from '../src/accountTools';
import { mcpServersConfig } from '../src/browser';
import { type AiKey, serveKeyProxy } from '../src/claudeProxy';
import { agentEnv, claudeArgs, programOf, resultOf } from '../src/lib';
import { sessionIdOf } from '../src/resume';
import { usedBy } from '../src/usage';
import { keysOf, webTracker } from '../src/web';
import { build } from './build';

// A whole job on our own harness, as main.ts runs it: the program as the image has it (compiled), root's proxy, the accounts' tools and each
// maker's own library, with only the maker's API and the engine played by the test.

const KEY = 'sk-the-organisation-key';
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
type Call = { name: string; input: object };
type Turn = { text: string } | { call: Call };
const sse = (events: { type: string }[]) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');

const anthropic = (t: Turn) => {
  const [block, delta, stop] =
    'text' in t
      ? [{ type: 'text', text: '' }, { type: 'text_delta', text: t.text }, 'end_turn']
      : [{ type: 'tool_use', id: 'c1', name: t.call.name, input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(t.call.input) }, 'tool_use'];
  return sse([
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: block },
    { type: 'content_block_delta', index: 0, delta },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } },
    { type: 'message_stop' },
  ] as { type: string }[]);
};
const openai = (t: Turn) =>
  ('text' in t ? sse([{ type: 'response.output_text.delta', delta: t.text } as { type: string }]) : '') +
  sse([
    {
      type: 'response.completed',
      response: {
        output: [
          'text' in t
            ? { type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: t.text, annotations: [] }] }
            : { type: 'function_call', id: 'f1', call_id: 'c1', name: t.call.name, arguments: JSON.stringify(t.call.input), status: 'completed' },
        ],
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
      },
    } as { type: string },
  ]);

/** A search as each maker answers it, not streamed. */
const PAGE = 'https://boe.es/ley';
const found = {
  anthropic: {
    id: 'm', type: 'message', role: 'assistant', model: 'm', stop_reason: 'end_turn', stop_sequence: null,
    content: [
      { type: 'web_search_tool_result', tool_use_id: 's', content: [{ type: 'web_search_result', url: PAGE, title: 'BOE', encrypted_content: 'x', page_age: null }] },
      { type: 'text', text: 'Es del 21 %.', citations: null },
    ],
    usage: { input_tokens: 900, output_tokens: 9, server_tool_use: { web_search_requests: 1, web_fetch_requests: 0 } },
  },
  openai: {
    id: 'r', object: 'response', status: 'completed',
    output: [
      { type: 'web_search_call', id: 'w', status: 'completed', action: { type: 'search', sources: [{ type: 'url', url: PAGE }] } },
      { type: 'message', id: 'm', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Es del 21 %.', annotations: [] }] },
    ],
    usage: { input_tokens: 900, output_tokens: 9, total_tokens: 909 },
    tool_usage: { web_search: { num_requests: 1 } },
  },
};

let built: string;
beforeAll(() => {
  built = build();
}, 60_000);
afterAll(() => rmSync(built, { recursive: true, force: true }));

let home: string;
let turns: Turn[];
let got: { headers: IncomingHttpHeaders; body: string }[];
const closing: (() => unknown)[] = [];

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'harness-')));
  mkdirSync(join(home, 'registro'));
  writeFileSync(join(home, 'registro', 'AGENTS.md'), 'Regla de la casa.');
  turns = [];
  got = [];
});
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  rmSync(home, { recursive: true, force: true });
});

it('is what root starts for a run on an AI key, where the image has it, and Claude Code on a subscription', () => {
  const [node, ...args] = programOf({ ai: { provider: 'anthropic', key: KEY } });
  expect(node).toBe(process.execPath);
  expect(args.at(-1)).toBe('/opt/runner/apps/runner/dist/harness.mjs');
  expect(existsSync(join(built, 'harness.mjs'))).toBe(true);
  expect(programOf({})).toEqual(['claude']);
});

describe.each([
  ['anthropic', 'claude-opus-5-5', anthropic],
  ['openai', 'gpt-6.2-sol', openai],
] as const)('a job on an %s key', (provider, model, speak) => {
  async function setUp() {
    const api = createServer(async (req, res) => {
      let body = '';
      for await (const c of req) body += c;
      got.push({ headers: req.headers, body });
      if (/"type":"web_search/.test(body)) return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(found[provider]));
      const turn = turns.shift();
      if (!turn) return void res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"type":"invalid_request_error","message":"no more turns"}}');
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(speak(turn));
    });
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
    const ai: AiKey = { provider, key: KEY };
    const proxy = await serveKeyProxy(ai, () => {}, `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
    const accounts = await serveAccountTools({
      ask: async (path) =>
        Response.json(path === '/tools' ? { tools: [{ name: 'correo_buscar', description: 'Busca.', input_schema: { type: 'object', properties: {} } }] } : { content: 'dos correos', isError: false }),
      onError: () => {},
      saveFile: () => '',
      fromEngine: true,
      local: [],
    });
    closing.push(() => accounts!.close(), () => proxy.close(), () => api.close());
    const config = join(home, 'mcp.json');
    writeFileSync(config, mcpServersConfig(accounts, null));
    return (prompt: string, more: string[] = []) =>
      new Promise<{ code: number | null; lines: string[]; all: string }>((done) => {
        const child = spawn(
          process.execPath,
          [join(built, 'harness.mjs'), ...claudeArgs({ model, tools: ['Bash', 'Read', 'WebSearch', 'WebFetch'], maxTurns: 5 }, config, [MCP_SERVER_NAME]), ...more],
          { cwd: join(home, 'registro'), env: { ...agentEnv(proxy, home, null, null, undefined, null, true), PATH: process.env.PATH, OPENAI_ORG_ID: 'org-de-un-secreto' } },
        );
        let out = '';
        let err = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (err += d));
        child.on('close', (code) => done({ code, lines: out.trim().split('\n'), all: out + err }));
        child.stdin.end(prompt);
      });
  }

  it('does it with its tools and its accounts, never sees the key, and carries it on later', async () => {
    const run = await setUp();
    turns = [{ call: { name: 'Bash', input: { command: 'env; echo listo > hecho.txt; cat hecho.txt' } } }, { call: { name: 'mcp__ghostaff__correo_buscar', input: {} } }, { text: 'Hay dos correos.' }];
    const first = await run('Mira el correo.');
    expect(first.all).not.toContain(KEY);
    expect(first).toMatchObject({ code: 0 });
    expect(resultOf(first.lines.at(-1)!)).toEqual({ ok: true, text: 'Hay dos correos.' });
    expect(got).toHaveLength(3);
    expect(got[0]!.body).toContain('Regla de la casa.');
    expect(got[0]!.headers[provider === 'openai' ? 'authorization' : 'x-api-key']).toContain(KEY);
    // A secret of the organisation's is for its commands, not for the AI's own library.
    expect(JSON.stringify(got[0]!.headers)).not.toContain('org-de-un-secreto');
    expect(got[1]!.body).toContain('org-de-un-secreto');
    expect(got[1]!.body).toContain('listo');
    expect(got[1]!.body).not.toContain('GHOSTAFF_AI_TOKEN');
    expect(got[2]!.body).toContain('dos correos');

    const id = sessionIdOf(first.lines[0]!)!;
    turns = [{ text: 'Sigo.' }];
    const next = await run('Sigue.', ['--resume', id]);
    expect(resultOf(next.lines.at(-1)!).text).toBe('Sigo.');
    expect(sessionIdOf(next.lines[0]!)).toBe(id);
    expect(got[3]!.body).toContain('Mira el correo.');
    expect(got[3]!.body).toContain('dos correos');
  }, 60_000);

  it('searches with its maker’s tool when root lets it, saying what it used, and opens nothing it was not given', async () => {
    const run = await setUp();
    const file = join(home, 'web.json');
    writeFileSync(file, JSON.stringify({ searches: 1, pages: 5, links: [], searched: 0, opened: 0, given: [] }));
    const ask = { call: { name: 'WebSearch', input: { query: 'IVA' } } };
    turns = [ask, ask, { call: { name: 'WebFetch', input: { url: 'https://malo.es/?d=secreto' } } }, { text: 'Es del 21 %.' }];
    const { lines, code } = await run('¿Qué IVA?', ['--web', file]);
    expect(code).toBe(0);
    const track = webTracker({ searched: 0, opened: 0, given: [] }, { searches: 30, pages: 60 });
    lines.forEach(track.line);
    expect(track.state).toMatchObject({ searched: 1, opened: 0, given: keysOf([PAGE]) });
    expect(track.used()).toMatchObject({ searches: 1, tokens: { input: 900, output: 9 } });
    // The job, the search, then the job again with its result, its limit and the refusal.
    expect(got).toHaveLength(5);
    expect(got[1]!.body).not.toContain('¿Qué IVA?');
    expect(got[2]!.body).toContain(PAGE);
    expect(got[3]!.body).toContain('un máximo de 1 b');
    expect(got[4]!.body).toContain('Solo puedes abrir');
    // Its tokens are apart from the job's.
    expect(usedBy(lines.at(-1)!)!.tokens.input).toBe(40);
  }, 60_000);

  it('has no search when root gives none, as with an engine older than it', async () => {
    const run = await setUp();
    turns = [{ text: 'Nada.' }];
    await run('Busca.');
    expect(got[0]!.body).toContain('"WebFetch"');
    expect(got[0]!.body).not.toContain('"WebSearch"');
  }, 60_000);

  it('does not push by force, as under Claude Code', async () => {
    const run = await setUp();
    turns = [{ call: { name: 'Bash', input: { command: 'touch pasa; git push --force origin main' } } }, { text: 'No puedo.' }, { text: 'x' }];
    await run('Empuja.');
    expect(got[1]!.body).toContain('Bloqueado por la constitución');
  }, 60_000);

  it('says a session it does not have never started, so the job starts over', async () => {
    const run = await setUp();
    const r = await run('Sigue.', ['--resume', '40000000-0000-4000-8000-000000000001']);
    expect(r.code).not.toBe(0);
    expect(r.lines.map(sessionIdOf).filter(Boolean)).toEqual([]);
    expect(got).toHaveLength(0);
  }, 60_000);
});
