// A headless browser for an agent that has one (agents.browser, docs/plans/ready/browser-on-the-runner.md):
// Playwright's MCP server over the image's Chromium, which Claude Code starts itself, as `agente`, from the run's
// MCP config. The profile lives in memory (`--isolated`), so nothing of one run's browsing reaches the next;
// Chromium has no sandbox of its own here (Dockerfile, /etc/chromium.d/ghostaff-no-sandbox): the container is the
// boundary. What the browser saves (screenshots, downloads) goes to `outputDir`, in the agent's home.

import { MCP_SERVER_NAME } from './accountTools';
import { EMULATOR_CALL_MS, EMULATOR_SERVER_NAME } from './emulator';

/** The browser's MCP server: its tools reach Claude Code as `mcp__playwright__…`. */
export const BROWSER_SERVER_NAME = 'playwright';

/** Debian's Chromium, from the image's apt install. */
const CHROMIUM = '/usr/bin/chromium';

export interface StdioServer {
  type: 'stdio';
  command: string;
  args: string[];
}

/** Playwright's MCP server (`@playwright/mcp`, installed globally in the image) as Claude Code starts it. */
export function browserServer(outputDir: string): StdioServer {
  return {
    type: 'stdio',
    command: 'playwright-mcp',
    args: ['--headless', '--isolated', '--no-sandbox', '--browser', 'chromium', '--executable-path', CHROMIUM, '--output-dir', outputDir],
  };
}

interface LocalServer {
  url: string;
  token: string;
}

/** The run's MCP config (`--mcp-config`): the accounts' tools, the browser and the Android phone, those it has. */
export function mcpServersConfig(account: LocalServer | null, browserOutputDir: string | null, emulator: LocalServer | null = null): string {
  const local = (s: LocalServer) => ({ type: 'http', url: s.url, headers: { Authorization: `Bearer ${s.token}` } });
  return JSON.stringify({
    mcpServers: {
      ...(account ? { [MCP_SERVER_NAME]: local(account) } : {}),
      ...(browserOutputDir ? { [BROWSER_SERVER_NAME]: browserServer(browserOutputDir) } : {}),
      ...(emulator ? { [EMULATOR_SERVER_NAME]: { ...local(emulator), timeout: EMULATOR_CALL_MS } } : {}),
    },
  });
}
