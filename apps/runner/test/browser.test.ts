import { describe, expect, it } from 'vitest';
import { BROWSER_SERVER_NAME, browserServer, mcpServersConfig } from '../src/browser';

describe('the browser served to Claude Code', () => {
  it('is Playwright’s MCP server attached, through the gate, to the Chromium the runner launched', () => {
    const s = browserServer('/home/agente/navegador', 'http://127.0.0.1:9222', 'http://127.0.0.1:7000/gate');
    expect(s.type).toBe('stdio');
    expect(s.command).toBe('ghostaff-gate');
    expect(s.args).toEqual(['playwright-mcp', '--cdp-endpoint', 'http://127.0.0.1:9222', '--output-dir', '/home/agente/navegador', '--idle-timeout', '0']);
    expect(s.env).toEqual({ GHOSTAFF_GATE: 'http://127.0.0.1:7000/gate' });
    for (const flag of ['--isolated', '--executable-path', '--headless']) expect(s.args).not.toContain(flag);
  });

  it('goes in one config with the accounts’ tools, or alone', () => {
    const both = JSON.parse(mcpServersConfig({ url: 'http://127.0.0.1:5000/mcp', token: 't' }, { outputDir: '/home/agente/navegador', cdpUrl: 'http://127.0.0.1:9222', gateUrl: 'http://127.0.0.1:7000/gate' }));
    expect(Object.keys(both.mcpServers).sort()).toEqual(['ghostaff', BROWSER_SERVER_NAME]);
    expect(both.mcpServers.ghostaff).toEqual({ type: 'http', url: 'http://127.0.0.1:5000/mcp', headers: { Authorization: 'Bearer t' } });
    const alone = JSON.parse(mcpServersConfig(null, { outputDir: '/home/agente/navegador', cdpUrl: 'http://127.0.0.1:9222', gateUrl: 'http://127.0.0.1:7000/gate' }));
    expect(Object.keys(alone.mcpServers)).toEqual([BROWSER_SERVER_NAME]);
    expect(BROWSER_SERVER_NAME).toBe('playwright');
  });
});
