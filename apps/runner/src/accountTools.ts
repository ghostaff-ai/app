// The connected accounts' tools of the run (apps/engine/src/runTools.ts), served to Claude Code as an MCP server
// on 127.0.0.1 behind a token only this run's Claude Code is given (docs/plans/ongoing/wearables.md, phase 3).
// Root asks the engine for the list and for each call with the run's nonce, which the agent never sees; the engine
// decides which tools the run has (its organisation's, the accounts its agent may use, reading only), so nothing
// here widens them: a name the engine did not list is refused before it is asked.
//
// A tool may answer with a file beside its text (a mail's attachment): `saveFile` writes it and the agent is told its
// path. The runner says it takes files (`files`) on every request, or the engine offers no such tool.
//
// The runner's own tools (`local`, necesito_persona: handoff.ts) are served on the same server, beside the engine's,
// and a run with no account tools still gets it for them. A call may wait for a person for many minutes, so answers
// go as SSE, with a `: keepalive` comment every 30 s that keeps the connection from looking idle. Claude Code does not
// count those as progress: what lets the call last is the server's `timeout` in the run's config (browser.ts).
//
// Stateless: each request gets its own MCP server and transport, so Claude Code started again in the same run (a
// session that did not resume) connects afresh.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, chownSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { AskEngine } from './pastRuns';

/** The server's name for Claude Code: its tools are `mcp__ghostaff__<name>`, as in the engine's chat. */
export const MCP_SERVER_NAME = 'ghostaff';

/** The Messages API caps tool names at 64; Claude Code adds `mcp__ghostaff__` (15). As the engine's toolServer.ts. */
const MAX_NAME = 64 - `mcp__${MCP_SERVER_NAME}__`.length;

/** A tool's name as Claude Code sees it: a long one cut, with a hash of the whole so two never meet. */
export function exposedName(name: string): string {
  if (name.length <= MAX_NAME) return name;
  const hash = createHash('sha256').update(name).digest('hex').slice(0, 8);
  return `${name.slice(0, MAX_NAME - 9)}_${hash}`;
}

export interface ListedTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

/** A tool the runner answers itself, without asking the engine. */
export interface LocalTool {
  spec: ListedTool;
  run(input: unknown): Promise<{ content: string; isError: boolean }>;
}

/** The engine's list, checked: what does not have a name, a description and an object schema is left out. */
export function readToolList(body: unknown): ListedTool[] {
  const tools = (body as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools)) throw new Error('the engine sent a tool list this runner cannot read');
  return tools.filter(
    (t): t is ListedTool =>
      t !== null &&
      typeof t === 'object' &&
      typeof t.name === 'string' &&
      t.name.length > 0 &&
      typeof t.description === 'string' &&
      t.input_schema !== null &&
      typeof t.input_schema === 'object' &&
      (t.input_schema as { type?: unknown }).type === 'object',
  );
}

/**
 * Writes files a tool handed over into `dir`, a folder of root's the agent (group `gid`) can read but not change: with
 * the folder its own, a link left in it would have root write somewhere else. The name comes from a stranger's mail.
 */
export function fileSaver(dir: string, gid: number): (name: string, bytes: Uint8Array) => string {
  let n = 0;
  return (name, bytes) => {
    const plain = name.normalize('NFC').replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^[.\s]+/, '').slice(-100) || 'archivo';
    const path = join(dir, `${++n}-${plain}`);
    writeFileSync(path, bytes, { mode: 0o640, flag: 'wx' });
    chownSync(path, process.getuid?.() ?? 0, gid);
    chmodSync(path, 0o640);
    return path;
  };
}

const FAILED = 'La herramienta ha fallado. Prueba otra vez en un momento.';

/** How often a call still running writes a `: keepalive` comment on its SSE answer. */
const KEEPALIVE_MS = 30_000;

/**
 * Serves the run's tools until closed: the engine's (`fromEngine`), asked for once, at the start, and the runner's
 * own (`local`), which win a name both have. Null when there are none (or the engine could not list its own and the
 * runner has none), so Claude Code is not given an empty server.
 */
export async function serveAccountTools(o: {
  ask: AskEngine;
  onError: (e: unknown) => void;
  saveFile: (name: string, bytes: Uint8Array) => string;
  fromEngine: boolean;
  local: LocalTool[];
}): Promise<{ url: string; token: string; close(): void } | null> {
  const { ask, onError, saveFile } = o;
  let listed: ListedTool[] = [];
  if (o.fromEngine) {
    try {
      const r = await ask('/tools', { files: true });
      if (!r.ok) throw new Error(`the engine refused the tool list: ${r.status}`);
      listed = readToolList(await r.json());
    } catch (e) {
      onError(e);
    }
  }
  type Served = { engine: ListedTool } | { local: LocalTool };
  const byExposed = new Map<string, Served>([
    ...listed.map((t) => [exposedName(t.name), { engine: t }] as const),
    ...o.local.map((t) => [exposedName(t.spec.name), { local: t }] as const),
  ]);
  if (byExposed.size === 0) return null;

  const callEngine = async (tool: ListedTool, input: unknown) => {
    const r = await ask('/tools/call', { name: tool.name, input, files: true });
    const out = (await r.json().catch(() => null)) as { content?: unknown; isError?: unknown; file?: { name?: unknown; base64?: unknown } } | null;
    if (!r.ok || typeof out?.content !== 'string') throw new Error(`the engine refused a tool call: ${r.status}`);
    const { name, base64 } = out.file ?? {};
    const saved = typeof name === 'string' && typeof base64 === 'string' ? `\nGuardado en: ${saveFile(name, Buffer.from(base64, 'base64'))}` : '';
    return { content: out.content + saved, isError: out.isError === true };
  };

  const mcpServer = () => {
    const mcp = new Server({ name: MCP_SERVER_NAME, version: '1.0.0' }, { capabilities: { tools: {} } });
    mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [...byExposed].map(([name, s]) => {
        const t = 'engine' in s ? s.engine : s.local.spec;
        return { name, description: t.description, inputSchema: t.input_schema as { type: 'object' } };
      }),
    }));
    mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
      const served = byExposed.get(req.params.name);
      if (!served) return { content: [{ type: 'text', text: `No existe la herramienta ${req.params.name}.` }], isError: true };
      const input = req.params.arguments ?? {};
      try {
        const out = 'engine' in served ? await callEngine(served.engine, input) : await served.local.run(input);
        return { content: [{ type: 'text', text: out.content }], isError: out.isError };
      } catch (e) {
        onError(e);
        return { content: [{ type: 'text', text: FAILED }], isError: true };
      }
    });
    return mcp;
  };

  const token = randomBytes(32).toString('hex');
  const expected = Buffer.from(`Bearer ${token}`);
  const http = createServer(async (req, res) => {
    const given = Buffer.from(req.headers.authorization ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected) || !req.url?.startsWith('/mcp')) {
      res.writeHead(401).end();
      return;
    }
    const mcp = mcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, keepAliveMs: KEEPALIVE_MS });
    res.on('close', () => {
      void transport.close();
      void mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e) {
      onError(e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`,
    token,
    close() {
      http.closeAllConnections();
      http.close();
    },
  };
}
