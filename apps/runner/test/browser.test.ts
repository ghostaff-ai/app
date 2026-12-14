import { describe, expect, it } from 'vitest';
import { BROWSER_SERVER_NAME, browserServer, mcpServersConfig } from '../src/browser';

describe('the browser served to Claude Code', () => {
  it('is Playwright’s MCP server over the image’s Chromium: headless, a profile kept in memory, no sandbox', () => {
    const s = browserServer('/home/agente/navegador');
    expect(s.type).toBe('stdio');
    expect(s.command).toBe('playwright-mcp');
    expect(s.args).toEqual(expect.arrayContaining(['--headless', '--isolated', '--no-sandbox', '--browser', 'chromium']));
    expect(s.args.slice(s.args.indexOf('--executable-path'), s.args.indexOf('--executable-path') + 2)).toEqual(['--executable-path', '/usr/bin/chromium']);
    expect(s.args.slice(s.args.indexOf('--output-dir'), s.args.indexOf('--output-dir') + 2)).toEqual(['--output-dir', '/home/agente/navegador']);
  });

  it('goes in one config with the accounts’ tools, or alone', () => {
    const both = JSON.parse(mcpServersConfig({ url: 'http://127.0.0.1:5000/mcp', token: 't' }, '/home/agente/navegador'));
    expect(Object.keys(both.mcpServers).sort()).toEqual(['ghostaff', BROWSER_SERVER_NAME]);
    expect(both.mcpServers.ghostaff).toEqual({ type: 'http', url: 'http://127.0.0.1:5000/mcp', headers: { Authorization: 'Bearer t' } });
    const alone = JSON.parse(mcpServersConfig(null, '/home/agente/navegador'));
    expect(Object.keys(alone.mcpServers)).toEqual([BROWSER_SERVER_NAME]);
    expect(BROWSER_SERVER_NAME).toBe('playwright');
  });
});
