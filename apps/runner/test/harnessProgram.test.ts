import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MCP_SERVER_NAME, serveAccountTools } from '../src/accountTools';
import { mcpServersConfig } from '../src/browser';
import { type AiKey, serveKeyProxy } from '../src/claudeProxy';
import { agentEnv, claudeArgs, programOf, resultOf } from '../src/lib';
import { sessionIdOf } from '../src/resume';

// A whole job on our own harness, as main.ts runs it: the program, root's proxy, the accounts' tools and each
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
  const [tsx, program] = programOf({ ai: { provider: 'anthropic', key: KEY } });
  const here = (p: string) => p.replace('/opt/runner/', at('../../../'));
  expect([tsx, program!].map((p) => existsSync(here(p)))).toEqual([true, true]);
  expect(here(program!)).toBe(at('../src/harness/main.ts'));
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
          at('../node_modules/.bin/tsx'),
          [at('../src/harness/main.ts'), ...claudeArgs({ model, tools: ['Bash', 'Read'], maxTurns: 5 }, config, [MCP_SERVER_NAME]), ...more],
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
