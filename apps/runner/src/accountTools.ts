// The connected accounts' tools of the run (apps/engine/src/runTools.ts), served to Claude Code as an MCP server
// on 127.0.0.1 behind a token only this run's Claude Code is given (docs/plans/ongoing/wearables.md, phase 3).
// Root asks the engine for the list and for each call with the run's nonce, which the agent never sees; the engine
// decides which tools the run has (its organisation's, the accounts its agent may use, reading only), so nothing
// here widens them: a name the engine did not list is refused before it is asked.
//
// Stateless: each request gets its own MCP server and transport, so Claude Code started again in the same run (a
// session that did not resume) connects afresh.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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

/** The MCP server config Claude Code reads (`--mcp-config`): the URL and the bearer, never an argument. */
export function mcpConfig(server: { url: string; token: string }): string {
  return JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { type: 'http', url: server.url, headers: { Authorization: `Bearer ${server.token}` } } } });
}

const FAILED = 'La herramienta ha fallado. Prueba otra vez en un momento.';

/**
 * Serves the run's tools until closed. The list is asked of the engine once, at the start; null when the run
 * has none (or the engine could not list them), so Claude Code is not given an empty server.
 */
export async function serveAccountTools(
  ask: AskEngine,
  onError: (e: unknown) => void,
): Promise<{ url: string; token: string; close(): void } | null> {
  let listed: ListedTool[];
  try {
    const r = await ask('/tools', {});
    if (!r.ok) throw new Error(`the engine refused the tool list: ${r.status}`);
    listed = readToolList(await r.json());
  } catch (e) {
    onError(e);
    return null;
  }
  if (listed.length === 0) return null;
  const byExposed = new Map(listed.map((t) => [exposedName(t.name), t] as const));

  const mcpServer = () => {
    const mcp = new Server({ name: MCP_SERVER_NAME, version: '1.0.0' }, { capabilities: { tools: {} } });
    mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [...byExposed].map(([name, t]) => ({ name, description: t.description, inputSchema: t.input_schema as { type: 'object' } })),
    }));
    mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
      const tool = byExposed.get(req.params.name);
      if (!tool) return { content: [{ type: 'text', text: `No existe la herramienta ${req.params.name}.` }], isError: true };
      try {
        const r = await ask('/tools/call', { name: tool.name, input: req.params.arguments ?? {} });
        const out = (await r.json().catch(() => null)) as { content?: unknown; isError?: unknown } | null;
        if (!r.ok || typeof out?.content !== 'string') throw new Error(`the engine refused a tool call: ${r.status}`);
        return { content: [{ type: 'text', text: out.content }], isError: out.isError === true };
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
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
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
