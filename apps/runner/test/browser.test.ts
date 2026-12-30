import { afterEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_SERVER_NAME, browserServer, closeBrowser, mcpServersConfig } from '../src/browser';

describe('the browser served to Claude Code', () => {
  it('is Playwright’s MCP server attached, through the gate, to the Chromium the runner launched', () => {
    const s = browserServer('/home/agente/navegador', 'http://127.0.0.1:9222', 'http://127.0.0.1:7000/gate');
    expect(s.type).toBe('stdio');
    expect(s.command).toBe('ghostaff-gate');
    expect(s.args).toEqual(['playwright-mcp', '--cdp-endpoint', 'http://127.0.0.1:9222', '--output-dir', '/home/agente/navegador', '--idle-timeout', '0']);
    expect(s.env).toEqual({ GHOSTAFF_GATE: 'http://127.0.0.1:7000/gate' });
    for (const flag of ['--isolated', '--executable-path', '--headless']) expect(s.args).not.toContain(flag);
  });

  it('gives the server with necesito_persona 45 minutes, past the longest hand-off (40), and only with a browser', () => {
    const account = { url: 'http://127.0.0.1:5000/mcp', token: 't' };
    const browser = { outputDir: '/o', cdpUrl: 'http://127.0.0.1:9222', gateUrl: 'http://127.0.0.1:7000/gate' };
    // Claude Code drops a call to an HTTP server silent for 5 minutes unless the server has its own `timeout`.
    expect(JSON.parse(mcpServersConfig(account, browser)).mcpServers.ghostaff.timeout).toBe(45 * 60_000);
    expect(JSON.parse(mcpServersConfig(account, null)).mcpServers.ghostaff.timeout).toBeUndefined();
  });

  it('goes in one config with the accounts’ tools, or alone', () => {
    const both = JSON.parse(mcpServersConfig({ url: 'http://127.0.0.1:5000/mcp', token: 't' }, { outputDir: '/home/agente/navegador', cdpUrl: 'http://127.0.0.1:9222', gateUrl: 'http://127.0.0.1:7000/gate' }));
    expect(Object.keys(both.mcpServers).sort()).toEqual(['ghostaff', BROWSER_SERVER_NAME]);
    expect(both.mcpServers.ghostaff).toEqual({ type: 'http', url: 'http://127.0.0.1:5000/mcp', headers: { Authorization: 'Bearer t' }, timeout: 2_700_000 });
    const alone = JSON.parse(mcpServersConfig(null, { outputDir: '/home/agente/navegador', cdpUrl: 'http://127.0.0.1:9222', gateUrl: 'http://127.0.0.1:7000/gate' }));
    expect(Object.keys(alone.mcpServers)).toEqual([BROWSER_SERVER_NAME]);
    expect(BROWSER_SERVER_NAME).toBe('playwright');
  });
});

describe('closing the run’s browser', () => {
  afterEach(() => vi.useRealTimers());

  function parts(cdpClose: () => Promise<void>) {
    const order: string[] = [];
    const errors: string[] = [];
    const browser = {
      handoff: { close: async () => void order.push('handoff') },
      cdp: {
        close: () => {
          order.push('cdp');
          return cdpClose();
        },
      },
      gate: { close: () => void order.push('gate') },
      chromium: { close: async () => void order.push('chromium') },
    };
    return { browser, order, errors, onError: (what: string, e: unknown) => void errors.push(`${what}: ${e instanceof Error ? e.message : String(e)}`) };
  }

  it('ends the hand-off, then its DevTools connection, the gate and Chromium, in that order', async () => {
    const t = parts(async () => {});
    await closeBrowser(t.browser, t.onError);
    expect(t.order).toEqual(['handoff', 'cdp', 'gate', 'chromium']);
    expect(t.errors).toEqual([]);
  });

  it('kills Chromium even when its DevTools connection never closes, after 2 s, and says so', async () => {
    vi.useFakeTimers();
    const t = parts(() => new Promise<void>(() => {}));
    let done = false;
    const closing = closeBrowser(t.browser, t.onError).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1_999);
    expect(done).toBe(false);
    expect(t.order).toEqual(['handoff', 'cdp']);
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(t.order).toEqual(['handoff', 'cdp', 'gate', 'chromium']);
    expect(t.errors).toEqual(['devtools not closed: closing the DevTools connection: no answer within 2000 ms']);
  });

  it('a step that fails skips none after it', async () => {
    const t = parts(async () => {
      throw new Error('socket hang up');
    });
    t.browser.handoff.close = async () => {
      throw new Error('engine down');
    };
    await closeBrowser(t.browser, t.onError);
    expect(t.order).toEqual(['cdp', 'gate', 'chromium']);
    expect(t.errors).toEqual(['hand-off not closed: engine down', 'devtools not closed: socket hang up']);
  });
});
