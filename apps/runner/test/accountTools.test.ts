import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exposedName, fileSaver, type LocalTool, readToolList, serveAccountTools } from '../src/accountTools';
import { mcpServersConfig } from '../src/browser';

const LIST = {
  tools: [
    { name: 'calendar_list', description: 'Lista el calendario', input_schema: { type: 'object', properties: { day: { type: 'string' } } } },
    { name: `x${'a'.repeat(80)}`, description: 'Un nombre largo', input_schema: { type: 'object', properties: {} } },
  ],
  accounts: ['Google'],
};

/** The engine as the runner asks it: what was asked, and an answer per path. */
function engine(answers: Record<string, (body: Record<string, unknown>) => Response>) {
  const asked: Array<{ path: string; body: Record<string, unknown> }> = [];
  const ask = async (path: string, body: Record<string, unknown>) => {
    asked.push({ path, body });
    const answer = answers[path];
    if (!answer) throw new Error(`unexpected ${path}`);
    return answer(body);
  };
  return { ask, asked };
}

const noFiles = (): string => {
  throw new Error('no file expected');
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function connect(s: { url: string; token: string }) {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: `Bearer ${s.token}` } } }));
  return client;
}

const LOCAL_SCHEMA = { type: 'object' as const, properties: { motivo: { type: 'string' } } };

/** A tool of the runner's own, as necesito_persona is. */
const localTool = (run: LocalTool['run'] = () => Promise.resolve({ content: 'hecho', isError: false })): LocalTool => ({
  spec: { name: 'necesito_persona', description: 'Pide una persona', input_schema: LOCAL_SCHEMA },
  run,
});

afterEach(() => vi.useRealTimers());

describe('the run’s connected accounts’ tools (accountTools.ts)', () => {
  it('lists the engine’s tools and runs a call through it, with the input given', async () => {
    const e = engine({
      '/tools': () => json(LIST),
      '/tools/call': (b) => json({ content: `hecho ${String(b.name)} ${JSON.stringify(b.input)}`, isError: false }),
    });
    const s = (await serveAccountTools({ ask: e.ask, onError: () => {}, saveFile: noFiles, fromEngine: true, local: [] }))!;
    try {
      const client = await connect(s);
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual(['calendar_list', exposedName(LIST.tools[1]!.name)]);
      expect(tools.every((t) => t.name.length <= 64 - 'mcp__ghostaff__'.length)).toBe(true);
      const out = await client.callTool({ name: 'calendar_list', arguments: { day: '2026-12-09' } });
      expect(out).toMatchObject({ content: [{ type: 'text', text: 'hecho calendar_list {"day":"2026-12-09"}' }], isError: false });
      // A long name reaches the engine whole.
      await client.callTool({ name: exposedName(LIST.tools[1]!.name), arguments: {} });
      expect(e.asked.map((a) => a.path)).toEqual(['/tools', '/tools/call', '/tools/call']);
      expect(e.asked[2]!.body.name).toBe(LIST.tools[1]!.name);
      await client.close();
      // Claude Code started again in the same run connects afresh.
      const again = await connect(s);
      expect((await again.listTools()).tools).toHaveLength(2);
      await again.close();
    } finally {
      s.close();
    }
  });

  it('writes a file the engine hands over and tells the agent its path; it says on every request that it takes them', async () => {
    const zip = Buffer.from([0x50, 0x4b, 0, 255, 10]);
    const e = engine({
      '/tools': () => json(LIST),
      '/tools/call': () => json({ content: 'Adjunto extracto.zip.', isError: false, file: { name: 'extracto.zip', base64: zip.toString('base64') } }),
    });
    const dir = mkdtempSync(join(tmpdir(), 'adjuntos-'));
    const s = (await serveAccountTools({ ask: e.ask, onError: () => {}, saveFile: fileSaver(dir, process.getgid!()), fromEngine: true, local: [] }))!;
    try {
      const client = await connect(s);
      const out = (await client.callTool({ name: 'calendar_list', arguments: {} })) as { content: { text: string }[] };
      const path = /^Adjunto extracto\.zip\.\nGuardado en: (.+)$/.exec(out.content[0]!.text)?.[1];
      expect(path).toBe(join(dir, '1-extracto.zip'));
      expect(readFileSync(path!).equals(zip)).toBe(true);
      expect(lstatSync(path!).mode & 0o777).toBe(0o640);
      expect(e.asked.every((a) => a.body.files === true)).toBe(true);
      await client.close();
    } finally {
      s.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a file’s name from a stranger never leaves the folder, and two of the same name are two files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'adjuntos-'));
    try {
      const save = fileSaver(dir, process.getgid!());
      const bytes = Buffer.from('x');
      const paths = ['../../etc/passwd', '..', '', 'a\nb.pdf', 'factura.pdf', 'factura.pdf', `${'ñ'.repeat(300)}.pdf`].map((n) => save(n, bytes));
      expect(paths.every((p) => dirname(p) === dir)).toBe(true);
      expect(new Set(paths).size).toBe(paths.length);
      expect(paths[4]).toBe(join(dir, '5-factura.pdf'));
      expect(paths[6]!.endsWith('.pdf')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a request without its token', async () => {
    const e = engine({ '/tools': () => json(LIST) });
    const s = (await serveAccountTools({ ask: e.ask, onError: () => {}, saveFile: noFiles, fromEngine: true, local: [] }))!;
    try {
      const res = await fetch(s.url, { method: 'POST', headers: { Authorization: 'Bearer nope', 'Content-Type': 'application/json' }, body: '{}' });
      expect(res.status).toBe(401);
    } finally {
      s.close();
    }
  });

  it('a name the engine did not list is refused without asking it; an engine that fails says the tool failed', async () => {
    const errors: unknown[] = [];
    const e = engine({ '/tools': () => json(LIST), '/tools/call': () => json({ error: 'not_allowed' }, 403) });
    const s = (await serveAccountTools({ ask: e.ask, onError: (x) => errors.push(x), saveFile: noFiles, fromEngine: true, local: [] }))!;
    try {
      const client = await connect(s);
      expect(await client.callTool({ name: 'calendar_create', arguments: {} })).toMatchObject({ isError: true });
      expect(e.asked.map((a) => a.path)).toEqual(['/tools']);
      expect(await client.callTool({ name: 'calendar_list', arguments: {} })).toMatchObject({
        isError: true,
        content: [{ type: 'text', text: 'La herramienta ha fallado. Prueba otra vez en un momento.' }],
      });
      expect(errors).toHaveLength(1);
      await client.close();
    } finally {
      s.close();
    }
  });

  it('serves nothing when the run has no tools or the engine cannot list them', async () => {
    expect(await serveAccountTools({ ask: engine({ '/tools': () => json({ tools: [], accounts: [] }) }).ask, onError: () => {}, saveFile: noFiles, fromEngine: true, local: [] })).toBeNull();
    const errors: unknown[] = [];
    expect(await serveAccountTools({ ask: engine({ '/tools': () => json({ error: 'x' }, 403) }).ask, onError: (x) => errors.push(x), saveFile: noFiles, fromEngine: true, local: [] })).toBeNull();
    expect(errors).toHaveLength(1);
  });

  it('serves the runner’s own tools to a run without account tools, without asking the engine', async () => {
    const e = engine({});
    const inputs: unknown[] = [];
    const s = (await serveAccountTools({ ask: e.ask, onError: () => {}, saveFile: noFiles, fromEngine: false, local: [localTool((input) => (inputs.push(input), Promise.resolve({ content: 'hecho', isError: false })))] }))!;
    try {
      const client = await connect(s);
      expect((await client.listTools()).tools).toEqual([{ name: 'necesito_persona', description: 'Pide una persona', inputSchema: LOCAL_SCHEMA }]);
      expect(await client.callTool({ name: 'necesito_persona', arguments: { motivo: 'Inicia sesión' } })).toMatchObject({ content: [{ type: 'text', text: 'hecho' }], isError: false });
      expect(inputs).toEqual([{ motivo: 'Inicia sesión' }]);
      expect(e.asked).toEqual([]);
      await client.close();
    } finally {
      s.close();
    }
  });

  it('beside the engine’s tools; an engine that cannot list them leaves the runner’s own', async () => {
    const both = (await serveAccountTools({ ask: engine({ '/tools': () => json(LIST) }).ask, onError: () => {}, saveFile: noFiles, fromEngine: true, local: [localTool()] }))!;
    const errors: unknown[] = [];
    const onlyOwn = (await serveAccountTools({ ask: engine({ '/tools': () => json({ error: 'x' }, 503) }).ask, onError: (x) => errors.push(x), saveFile: noFiles, fromEngine: true, local: [localTool()] }))!;
    try {
      const client = await connect(both);
      expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['calendar_list', exposedName(LIST.tools[1]!.name), 'necesito_persona']);
      await client.close();
      const own = await connect(onlyOwn);
      expect((await own.listTools()).tools.map((t) => t.name)).toEqual(['necesito_persona']);
      expect(errors).toHaveLength(1);
      await own.close();
    } finally {
      both.close();
      onlyOwn.close();
    }
  });

  it('a runner tool that throws says the tool failed', async () => {
    const errors: unknown[] = [];
    const s = (await serveAccountTools({ ask: engine({}).ask, onError: (x) => errors.push(x), saveFile: noFiles, fromEngine: false, local: [localTool(() => Promise.reject(new Error('relay down')))] }))!;
    try {
      const client = await connect(s);
      expect(await client.callTool({ name: 'necesito_persona', arguments: {} })).toMatchObject({
        isError: true,
        content: [{ type: 'text', text: 'La herramienta ha fallado. Prueba otra vez en un momento.' }],
      });
      expect(errors).toHaveLength(1);
      await client.close();
    } finally {
      s.close();
    }
  });

  it('a call held 61 s gets keepalive comments, then its answer', async () => {
    let finish!: (v: { content: string; isError: boolean }) => void;
    let started!: () => void;
    const running = new Promise<void>((r) => (started = r));
    const s = (await serveAccountTools({
      ask: engine({}).ask,
      onError: () => {},
      saveFile: noFiles,
      fromEngine: false,
      local: [localTool(() => (started(), new Promise((r) => (finish = r))))],
    }))!;
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const res = await fetch(s.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'necesito_persona', arguments: { motivo: 'Inicia sesión' } } }),
      });
      expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
      await running;
      vi.advanceTimersByTime(61_000);
      finish({ content: '{"resultado":"hecho"}', isError: false });
      const body = await res.text();
      expect(body.match(/^: keepalive$/gm)).toHaveLength(2);
      expect(body).toContain('{\\"resultado\\":\\"hecho\\"}');
    } finally {
      s.close();
    }
  });

  it('leaves out what is not a tool, and the config carries the bearer in a header', () => {
    expect(readToolList({ tools: [{ name: 'a', description: 'b', input_schema: { type: 'string' } }, null, ...LIST.tools] })).toHaveLength(2);
    expect(() => readToolList({})).toThrow();
    expect(JSON.parse(mcpServersConfig({ url: 'http://127.0.0.1:1/mcp', token: 't' }, null))).toEqual({
      mcpServers: { ghostaff: { type: 'http', url: 'http://127.0.0.1:1/mcp', headers: { Authorization: 'Bearer t' } } },
    });
  });
});
