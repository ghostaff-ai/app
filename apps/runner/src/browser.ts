// A headless browser for an agent that has one (agents.browser, docs/plans/ready/browser-on-the-runner.md):
// Playwright's MCP server, which Claude Code starts itself, as `agente`, from the run's MCP config, attached to
// the Chromium the runner launched (chromium.ts) so a person can take over the same tab. It starts through
// `ghostaff-gate`, the wrapper that holds the agent's browser calls while the person has the tab. What the browser
// saves (screenshots, downloads) goes to `outputDir`, in the agent's home.

import { MCP_SERVER_NAME } from './accountTools';
import { EMULATOR_CALL_MS, EMULATOR_SERVER_NAME } from './emulator';

/** The browser's MCP server: its tools reach Claude Code as `mcp__playwright__…`. */
export const BROWSER_SERVER_NAME = 'playwright';

export interface StdioServer {
  type: 'stdio';
  command: string;
  args: string[];
}

/**
 * Playwright's MCP server (`@playwright/mcp`, installed globally in the image) attached to the runner's Chromium
 * at `cdpUrl`, behind `ghostaff-gate` (which learns the gate's address from `GHOSTAFF_GATE`). `--idle-timeout 0`:
 * the runner owns the browser's life, Playwright must not close it.
 */
export function browserServer(outputDir: string, cdpUrl: string, gateUrl: string): StdioServer & { env: Record<string, string> } {
  return {
    type: 'stdio',
    command: 'ghostaff-gate',
    args: ['playwright-mcp', '--cdp-endpoint', cdpUrl, '--output-dir', outputDir, '--idle-timeout', '0'],
    env: { GHOSTAFF_GATE: gateUrl },
  };
}

interface LocalServer {
  url: string;
  token: string;
}

/** The run's MCP config (`--mcp-config`): the accounts' tools, the browser and the Android phone, those it has. */
export function mcpServersConfig(account: LocalServer | null, browser: { outputDir: string; cdpUrl: string; gateUrl: string } | null, emulator: LocalServer | null = null): string {
  const local = (s: LocalServer) => ({ type: 'http', url: s.url, headers: { Authorization: `Bearer ${s.token}` } });
  return JSON.stringify({
    mcpServers: {
      ...(account ? { [MCP_SERVER_NAME]: local(account) } : {}),
      ...(browser ? { [BROWSER_SERVER_NAME]: browserServer(browser.outputDir, browser.cdpUrl, browser.gateUrl) } : {}),
      ...(emulator ? { [EMULATOR_SERVER_NAME]: { ...local(emulator), timeout: EMULATOR_CALL_MS } } : {}),
    },
  });
}
