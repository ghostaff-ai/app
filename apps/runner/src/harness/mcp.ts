// The MCP servers of a run (its connected accounts' tools, accountTools.ts; the browser, browser.ts; the phone, emulator.ts), from the same
// config Claude Code is given, with their tools under the same names: `mcp__<server>__<tool>`.

import { readFileSync } from 'node:fs';
import type { Picture } from '@ghostaff/harness';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { clipMiddle, type JobTools } from './tools';

type ServerConfig = { type: 'http'; url: string; headers?: Record<string, string>; timeout?: number } | { type: 'stdio'; command: string; args?: string[]; env?: Record<string, string> };

/** As long as the engine's slowest tool may take, which is waiting for something (`esperar`); a server's own `timeout` in the config goes first. */
const CALL_MS = 15 * 60_000;

const PICTURE = /^image\/(jpeg|png|webp|gif)$/;

export interface McpTools extends JobTools {
  close(): Promise<void>;
}

/**
 * Connects to every server of the config that `allowed` names. One that does not answer is left out and told to
 * `onError`: the job goes on without it, as Claude Code's does.
 */
export async function mcpTools(configPath: string, allowed: string[], cwd: string, onError: (server: string, e: unknown) => void): Promise<McpTools> {
  const { mcpServers } = JSON.parse(readFileSync(configPath, 'utf8')) as { mcpServers: Record<string, ServerConfig> };
  const clients: Client[] = [];
  const tools = new Map<string, { client: Client; name: string; timeout: number }>();
  const specs: JobTools['specs'] = [];
  for (const [server, config] of Object.entries(mcpServers)) {
    const all = allowed.includes(`mcp__${server}`);
    const client = new Client({ name: 'ghostaff', version: '1.0.0' });
    try {
      const transport =
        config.type === 'http'
          ? new StreamableHTTPClientTransport(new URL(config.url), { requestInit: { headers: config.headers ?? {} } })
          : new StdioClientTransport({ command: config.command, args: config.args ?? [], env: { ...getDefaultEnvironment(), ...(config.env ?? {}) }, cwd, stderr: 'inherit' });
      await client.connect(transport as Transport);
      clients.push(client);
      let cursor: string | undefined;
      do {
        const page = await client.listTools(cursor ? { cursor } : {});
        for (const t of page.tools) {
          const name = `mcp__${server}__${t.name}`;
          if (!all && !allowed.includes(name)) continue;
          tools.set(name, { client, name: t.name, timeout: (config.type === 'http' && config.timeout) || CALL_MS });
          specs.push({ name, description: t.description ?? '', input_schema: t.inputSchema });
        }
        cursor = page.nextCursor;
      } while (cursor);
    } catch (e) {
      onError(server, e);
      await client.close().catch(() => {});
    }
  }
  return {
    specs,
    async run(name, input, signal) {
      const tool = tools.get(name);
      if (!tool) return { content: `No tienes la herramienta ${name}.`, isError: true };
      try {
        const out = await tool.client.callTool({ name: tool.name, arguments: (input ?? {}) as Record<string, unknown> }, undefined, {
          timeout: tool.timeout,
          ...(signal ? { signal } : {}),
        });
        const blocks = (Array.isArray(out.content) ? out.content : []) as { type: string; text?: string; data?: string; mimeType?: string }[];
        const images = blocks.flatMap((b): Picture[] => (b.type === 'image' && b.data && PICTURE.test(b.mimeType ?? '') ? [{ mediaType: b.mimeType as Picture['mediaType'], data: b.data }] : []));
        const text = blocks.flatMap((b) => (b.type === 'text' && b.text ? [b.text] : [])).join('\n');
        return { content: clipMiddle(text, 60_000) || '(sin texto)', isError: out.isError === true, ...(images.length ? { images } : {}) };
      } catch (e) {
        return { content: `La herramienta ha fallado: ${e instanceof Error ? e.message : String(e)}`, isError: true };
      }
    },
    async close() {
      await Promise.all(clients.map((c) => c.close().catch(() => {})));
    },
  };
}
