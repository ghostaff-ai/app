import { describe, expect, it } from 'vitest';
import type { ChatDeps } from '../src/chat';
import { runAgentTools } from '../src/runTools';
import { restrictTo, type AgentTools, type ToolOutcome } from '../src/tools';

const ok: ToolOutcome = { content: 'ok', isError: false };

/** Two connected accounts: Google's calendar tool, and a bank's accounts tool (an explicit-grant connector). */
function fixture(): AgentTools {
  const provider: Record<string, string> = { calendar_events: 'google', banco_cuentas: 'banco' };
  return {
    specs: [
      { name: 'calendar_events', description: 'd', input_schema: { type: 'object', properties: {} } },
      { name: 'banco_cuentas', description: 'd', input_schema: { type: 'object', properties: {} } },
    ],
    accounts: ['Google', 'Banco'],
    accountProviders: ['google', 'banco'],
    stepFor: (n) => n,
    writes: () => false,
    actionFor: (n) => n,
    providerOf: (n) => provider[n],
    run: async () => ok,
  };
}

const names = (t: AgentTools) => t.specs.map((s) => s.name);

describe('restrictTo', () => {
  it('leaves every tool but the explicit-grant ones when the agent has no list', () => {
    const t = restrictTo(fixture(), null);
    expect(names(t)).toEqual(['calendar_events']);
    expect(t.accounts).toEqual(['Google']);
    expect(t.accountProviders).toEqual(['google']);
  });

  it('refuses a call to an explicit-grant tool the agent was never given', async () => {
    const t = restrictTo(fixture(), undefined);
    expect((await t.run('banco_cuentas', {})).isError).toBe(true);
    expect(await t.run('calendar_events', {})).toEqual(ok);
  });

  it('keeps only the bank when the agent was given it alone', () => {
    expect(names(restrictTo(fixture(), ['banco']))).toEqual(['banco_cuentas']);
  });

  it('keeps both when the agent was given both', () => {
    expect(names(restrictTo(fixture(), ['google', 'banco']))).toEqual(['calendar_events', 'banco_cuentas']);
  });

  it('keeps a provider outside the catalogue as before', () => {
    const t = fixture();
    t.providerOf = (n) => (n === 'calendar_events' ? 'xwordpress' : 'banco');
    expect(names(restrictTo(t, null))).toEqual(['calendar_events']);
  });
});

describe('runAgentTools', () => {
  const chat = { toolsFor: async () => fixture() } as unknown as ChatDeps;

  it('lists no bank tool for an agent whose accounts are null', async () => {
    const t = await runAgentTools(chat, { orgId: 'o', accounts: null });
    expect(names(t).filter((n) => n.startsWith('banco_'))).toEqual([]);
    expect(names(t)).toEqual(['calendar_events']);
  });

  it('lists it once the agent was given the bank', async () => {
    const t = await runAgentTools(chat, { orgId: 'o', accounts: ['banco'] });
    expect(names(t)).toEqual(['banco_cuentas']);
  });
});
