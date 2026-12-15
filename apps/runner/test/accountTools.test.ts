import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exposedName, fileSaver, readToolList, serveAccountTools } from '../src/accountTools';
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

describe('the run’s connected accounts’ tools (accountTools.ts)', () => {
  it('lists the engine’s tools and runs a call through it, with the input given', async () => {
    const e = engine({
      '/tools': () => json(LIST),
      '/tools/call': (b) => json({ content: `hecho ${String(b.name)} ${JSON.stringify(b.input)}`, isError: false }),
    });
    const s = (await serveAccountTools(e.ask, () => {}, noFiles))!;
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
    const s = (await serveAccountTools(e.ask, () => {}, fileSaver(dir, process.getgid!())))!;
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
    const s = (await serveAccountTools(e.ask, () => {}, noFiles))!;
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
    const s = (await serveAccountTools(e.ask, (x) => errors.push(x), noFiles))!;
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
    expect(await serveAccountTools(engine({ '/tools': () => json({ tools: [], accounts: [] }) }).ask, () => {}, noFiles)).toBeNull();
    const errors: unknown[] = [];
    expect(await serveAccountTools(engine({ '/tools': () => json({ error: 'x' }, 403) }).ask, (x) => errors.push(x), noFiles)).toBeNull();
    expect(errors).toHaveLength(1);
  });

  it('leaves out what is not a tool, and the config carries the bearer in a header', () => {
    expect(readToolList({ tools: [{ name: 'a', description: 'b', input_schema: { type: 'string' } }, null, ...LIST.tools] })).toHaveLength(2);
    expect(() => readToolList({})).toThrow();
    expect(JSON.parse(mcpServersConfig({ url: 'http://127.0.0.1:1/mcp', token: 't' }, null))).toEqual({
      mcpServers: { ghostaff: { type: 'http', url: 'http://127.0.0.1:1/mcp', headers: { Authorization: 'Bearer t' } } },
    });
  });
});
