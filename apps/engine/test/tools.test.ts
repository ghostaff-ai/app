import { describe, expect, it } from 'vitest';
import type { ChatDeps } from '../src/chat';
import { runAgentTools } from '../src/runTools';
import { financeToolsOf, mergeAll, NO_TOOLS, restrictTo, type AgentTools, type ToolOutcome } from '../src/tools';
import { step, stepKindOf } from '../src/tools';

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
    stepFor: (n) => step(n),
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

describe('the finance tools in a run (one seam: financeToolsFor)', () => {
  /** Google from the accounts, the bank from the finance seam. */
  const google = (): AgentTools => {
    const f = fixture();
    return { ...f, specs: f.specs.slice(0, 1), accounts: ['Google'], accountProviders: ['google'], providerOf: (n) => (n === 'calendar_events' ? 'google' : undefined) };
  };
  const bank = (): AgentTools => {
    const f = fixture();
    return { ...f, specs: f.specs.slice(1), accounts: ['Banco'], accountProviders: ['banco'], providerOf: (n) => (n === 'banco_cuentas' ? 'banco' : undefined) };
  };
  const chat = { toolsFor: async () => google(), financeToolsFor: async () => bank() } as unknown as ChatDeps;

  it('reach a run only when its agent was given the bank', async () => {
    expect(names(await runAgentTools(chat, { orgId: 'o', accounts: null }))).toEqual(['calendar_events']);
    const given = await runAgentTools(chat, { orgId: 'o', accounts: ['google', 'banco'] });
    expect(names(given)).toEqual(['calendar_events', 'banco_cuentas']);
    expect(await given.run('banco_cuentas', {})).toEqual(ok);
  });

  it('financeToolsOf reads the preview list once and asks only the providers on it; none on it, none asked', async () => {
    const asked: string[] = [];
    let reads = 0;
    const previews: Record<string, string[]> = { mine: ['banco'], others: [] };
    const of = financeToolsOf(
      async (orgId) => (reads++, previews[orgId] ?? []),
      [
        ['banco', async () => (asked.push('banco'), bank())],
        ['traderepublic', async () => (asked.push('traderepublic'), NO_TOOLS)],
        ['myinvestor', async () => (asked.push('myinvestor'), NO_TOOLS)],
      ],
    );
    expect(await of('others')).toBe(NO_TOOLS);
    expect(asked).toEqual([]);
    expect(reads).toBe(1);
    expect(names(await of('mine'))).toEqual(['banco_cuentas']);
    expect(asked).toEqual(['banco']);
    expect(reads).toBe(2);
  });

  it('financeToolsOf: one provider failing costs only its own tools', async () => {
    const of = financeToolsOf(async () => ['banco', 'traderepublic'], [
      ['banco', async () => bank()],
      ['traderepublic', async () => Promise.reject(new Error('down'))],
    ]);
    expect(names(await of('o'))).toEqual(['banco_cuentas']);
  });

  it('mergeAll leaves out what has no tools, and the base alone is itself', () => {
    const base = google();
    expect(mergeAll(base, NO_TOOLS)).toBe(base);
    expect(names(mergeAll(base, NO_TOOLS, bank()))).toEqual(['calendar_events', 'banco_cuentas']);
    expect(mergeAll(NO_TOOLS, NO_TOOLS)).toBe(NO_TOOLS);
  });
});

describe('the health tools in a run (wearables.md, Readers)', () => {
  const health = (): AgentTools => ({
    ...NO_TOOLS,
    specs: [{ name: 'health_metrics', description: 'd', input_schema: { type: 'object', properties: {} } }],
    accounts: ['Salud'],
    accountProviders: [''],
    writes: () => false,
    run: async () => ok,
  });

  it('reach a run of any agent of the space, whatever accounts it was given, and only read', async () => {
    const chat = { toolsFor: async () => fixture(), healthToolsFor: async () => health() } as unknown as ChatDeps;
    for (const accounts of [null, [], ['banco']]) {
      const t = await runAgentTools(chat, { orgId: 'o', accounts });
      expect(names(t)).toContain('health_metrics');
      expect(t.accounts).toContain('Salud');
      expect(await t.run('health_metrics', {})).toEqual(ok);
    }
  });

  it('cost a run nothing but themselves when they cannot be read', async () => {
    const chat = { toolsFor: async () => fixture(), healthToolsFor: async () => Promise.reject(new Error('down')) } as unknown as ChatDeps;
    expect(names(await runAgentTools(chat, { orgId: 'o', accounts: null }))).toEqual(['calendar_events']);
  });
});

describe('stepKindOf', () => {
  // A connected account's step says what it is about by the account's area in Conexiones (agent-working-look.md, PR 2).
  it('reads an account\'s area', () => {
    expect(stepKindOf('holded')).toBe('money');
    expect(stepKindOf('instagram')).toBe('social');
    expect(stepKindOf('wordpress')).toBe('web');
    expect(stepKindOf('hubspot')).toBe('people');
    expect(stepKindOf('notion')).toBe('tasks');
    expect(stepKindOf('mailchimp')).toBe('mail');
  });

  it('says more than the area for Google\'s apps that are not documents', () => {
    expect(stepKindOf('google')).toBe('files');
    expect(stepKindOf('searchconsole')).toBe('web');
    expect(stepKindOf('youtube')).toBe('social');
  });

  it('is «other» for an account outside the catalogue', () => {
    expect(stepKindOf('xwordpress')).toBe('other');
  });
});
