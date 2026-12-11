// The bank and broker secrets whose row went or never came (connectionSecretOrphans.ts): the tick removes them from
// the vault by the name each was written under, and one the vault refuses never holds up the rest.

import { describe, expect, it, vi } from 'vitest';
import {
  CONNECTION_SECRET_GRACE_MS,
  type ConnectionSecretOrphan,
  type ConnectionSecretOrphans,
  secretNameOf,
  sweepConnectionSecrets,
} from '../src/connectionSecretOrphans';
import { bankSecretName, loginSecretName, MemoryVault, pendingLoginSecretName } from '../src/vault';

const ORG = '10000000-0000-0000-0000-000000000001';
const NOW = new Date('2026-12-11T10:00:00Z');

function queueOf(items: ConnectionSecretOrphan[]) {
  const asked: Date[] = [];
  const forgotten: ConnectionSecretOrphan[] = [];
  const postponed: ConnectionSecretOrphan[] = [];
  const orphans: ConnectionSecretOrphans = {
    queue: async () => {},
    due: async (max, before) => (asked.push(before), items.slice(0, max)),
    forget: async (o) => void forgotten.push(o),
    postpone: async (o) => void postponed.push(o),
  };
  return { orphans, asked, forgotten, postponed };
}

describe('the bank and broker secrets nothing leads to', () => {
  const bank: ConnectionSecretOrphan = { orgId: ORG, kind: 'bank', key: 'CaixaBank' };
  const login: ConnectionSecretOrphan = { orgId: ORG, kind: 'login', key: 'traderepublic' };
  const pending: ConnectionSecretOrphan = { orgId: ORG, kind: 'login-pending', key: 'p'.repeat(43) };

  it('are named as the vault names them', () => {
    expect(secretNameOf(bank)).toBe(bankSecretName(ORG, 'CaixaBank'));
    expect(secretNameOf(login)).toBe(loginSecretName(ORG, 'traderepublic'));
    expect(secretNameOf(pending)).toBe(pendingLoginSecretName(ORG, 'p'.repeat(43)));
  });

  it('go from the vault, then from the queue, once queued long enough for any connect under way to be over', async () => {
    const vault = new MemoryVault();
    for (const o of [bank, login, pending]) await vault.put(secretNameOf(o), '{}', {});
    await vault.put(bankSecretName(ORG, 'Revolut'), '{}', {});
    const q = queueOf([bank, login, pending]);
    expect(await sweepConnectionSecrets(q.orphans, vault, NOW)).toBe(3);
    expect(q.asked).toEqual([new Date(NOW.getTime() - CONNECTION_SECRET_GRACE_MS)]);
    expect(CONNECTION_SECRET_GRACE_MS).toBeGreaterThan(10 * 60_000);
    expect([...vault.secrets.keys()]).toEqual([bankSecretName(ORG, 'Revolut')]);
    expect(q.forgotten).toEqual([bank, login, pending]);
  });

  it('one the vault refuses goes to the back of the queue, logged by its kind only; the rest still go', async () => {
    const vault = new MemoryVault();
    const remove = vault.remove.bind(vault);
    vault.remove = async (name) => {
      if (name === secretNameOf(login)) throw new Error('vault down');
      return remove(name);
    };
    const q = queueOf([bank, login, pending]);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await sweepConnectionSecrets(q.orphans, vault, NOW)).toBe(2);
      const lines = error.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(lines).toEqual([{ severity: 'ERROR', message: 'engine.connection.secret.sweep.failed', orgId: ORG, kind: 'login', error: { name: 'Error' } }]);
    } finally {
      error.mockRestore();
    }
    expect(q.postponed).toEqual([login]);
    expect(q.forgotten).toEqual([bank, pending]);
  });
});
