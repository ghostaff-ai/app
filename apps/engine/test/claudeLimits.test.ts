import type { Limits } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { type PrintRunner, Slots } from '../src/claudeCode';
import { CHECK_EVERY_MS, claudeLimits, type LimitsStore, PROBE_MODEL } from '../src/claudeLimits';
import { Refusal } from '../src/connections';
import { MemoryVault, aiSecretName } from '../src/vault';

const ORG = 'org-1';
const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = `sk-ant-oat01-${'t'.repeat(90)}`;
const RESET = 1_900_000_000;
const EVENT = JSON.stringify({
  type: 'rate_limit_event',
  rate_limit_info: {
    status: 'allowed',
    unifiedWindows: { five_hour: { utilization: 0.1, resetsAt: RESET, status: 'allowed' }, seven_day: { utilization: 0.4, resetsAt: RESET, status: 'allowed' } },
  },
});
const OK = JSON.stringify({ type: 'result', subtype: 'success', is_error: false });

function setup(opts: { limits?: Limits | null; lines?: string[]; now?: Date } = {}) {
  const saved: Limits[] = [];
  const store: LimitsStore = {
    claudeAccount: async (orgId, id) => (orgId === ORG && id === ID && opts.limits !== null ? { limits: opts.limits ?? {} } : null),
    saveLimits: async (orgId, id, limits) => {
      expect([orgId, id]).toEqual([ORG, ID]);
      saved.push(limits);
    },
  };
  const calls: { args: string[]; token: string }[] = [];
  const run: PrintRunner = (args, o) => {
    calls.push({ args, token: o.token });
    return {
      lines: (async function* () {
        yield* opts.lines ?? [EVENT, OK];
      })(),
      done: Promise.resolve(0),
      kill: async () => {},
    };
  };
  const vault = new MemoryVault();
  let now = opts.now ?? new Date('2026-12-19T10:00:00Z');
  const read = claudeLimits({ store, vault, run, slots: new Slots(1), now: () => now });
  return { read, saved, calls, vault, later: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

describe('reading a Claude subscription’s limits when nobody knows them', () => {
  it('makes one tiny call with the cheapest model and the account’s token, and saves what it reported', async () => {
    const t = setup();
    await t.vault.put(aiSecretName(ORG, ID), TOKEN, {});
    const limits = await t.read(ORG, ID);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.token).toBe(TOKEN);
    expect(t.calls[0]!.args).toEqual(expect.arrayContaining(['--model', PROBE_MODEL, '--no-session-persistence']));
    expect(t.saved).toHaveLength(1);
    expect(t.saved[0]!.sevenDay).toEqual({ utilization: 0.4, resetsAt: new Date(RESET * 1000).toISOString(), status: 'allowed' });
    expect(t.saved[0]!.fiveHour?.utilization).toBe(0.1);
    expect(limits?.sevenDay?.utilization).toBe(0.4);
  });

  it('makes no call when the week it knows has not reset', async () => {
    const t = setup({ limits: { sevenDay: { utilization: 0.2, resetsAt: '2999-01-01T00:00:00Z', status: 'allowed' } } });
    await t.vault.put(aiSecretName(ORG, ID), TOKEN, {});
    expect((await t.read(ORG, ID))?.sevenDay?.utilization).toBe(0.2);
    expect(t.calls).toHaveLength(0);
  });

  it('asks again once the week it knows has reset', async () => {
    const t = setup({ limits: { sevenDay: { utilization: 0.9, resetsAt: '2026-12-18T00:00:00Z', status: 'allowed' } } });
    await t.vault.put(aiSecretName(ORG, ID), TOKEN, {});
    expect((await t.read(ORG, ID))?.sevenDay?.utilization).toBe(0.4);
    expect(t.calls).toHaveLength(1);
  });

  it('asks one account at most once a while, and two at once share the call', async () => {
    const t = setup({ lines: [OK] });
    await t.vault.put(aiSecretName(ORG, ID), TOKEN, {});
    const [a, b] = await Promise.all([t.read(ORG, ID), t.read(ORG, ID)]);
    expect([a, b]).toEqual([null, null]);
    await t.read(ORG, ID);
    expect(t.calls).toHaveLength(1);
    t.later(CHECK_EVERY_MS);
    await t.read(ORG, ID);
    expect(t.calls).toHaveLength(2);
    expect(t.saved).toEqual([]);
  });

  it('refuses what is not a Claude subscription of the organisation, and a token Anthropic turns down', async () => {
    const missing = setup({ limits: null });
    await expect(missing.read(ORG, ID)).rejects.toMatchObject({ status: 404 });

    const noToken = setup();
    await expect(noToken.read(ORG, ID)).rejects.toMatchObject({ code: 'no_token' });
    expect(noToken.calls).toHaveLength(0);

    const refused = setup({ lines: [JSON.stringify({ type: 'result', is_error: true, api_error_status: 401 })] });
    await refused.vault.put(aiSecretName(ORG, ID), TOKEN, {});
    const e = await refused.read(ORG, ID).catch((x) => x);
    expect(e).toBeInstanceOf(Refusal);
    expect(e.code).toBe('refused');
    expect(refused.saved).toEqual([]);
  });
});
