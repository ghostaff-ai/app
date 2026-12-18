import type { Connection } from '@ghostaff/shared';
import { accountShares, agentShares } from '@/lib/connections';
import { foldShares, shareLabel, wholePercents } from '@/lib/shares';

const conn = (p: Partial<Connection>) => ({ id: 'x', kind: 'ai', provider: 'anthropic', method: 'api_key', label: null, limits: {}, ...p }) as Connection;

describe('whole percentages', () => {
  it('always add up to 100', () => {
    expect(wholePercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(wholePercents([34, 27, 18, 13, 8])).toEqual([34, 27, 18, 13, 8]);
  });

  it('are all zero when nothing was used, not a division by zero', () => {
    expect(wholePercents([0, 0])).toEqual([0, 0]);
    expect(wholePercents([])).toEqual([]);
  });

  it('say a part too small to count is there', () => {
    expect(shareLabel(0, 0.001)).toBe('<1 %');
    expect(shareLabel(0, 0)).toBe('0 %');
  });
});

it('folds past five parts into «Otros», keeping the whole', () => {
  const shares = [6, 5, 4, 3, 2, 1].map((value) => ({ key: `${value}`, name: `${value}`, value }));
  expect(foldShares(shares).map((s) => [s.name, s.value])).toEqual([['6', 6], ['5', 5], ['4', 4], ['3', 3], ['Otros', 3]]);
  expect(foldShares(shares.slice(1))).toHaveLength(5);
});

it('names each agent, and puts what no known agent did under «Sin agente», the most first', () => {
  const agents = [{ id: 'f', name: 'Finanzas' }, { id: 'r', name: 'Redes' }];
  const use = [{ agentId: 'f', value: 5 }, { agentId: null, value: 2 }, { agentId: 'r', value: 2.5 }, { agentId: 'gone', value: 1 }];
  expect(agentShares(use, agents)).toEqual([
    { key: 'f', name: 'Finanzas', value: 5 },
    { key: 'none', name: 'Sin agente', value: 3 },
    { key: 'r', name: 'Redes', value: 2.5 },
  ]);
});

describe('each account', () => {
  const now = new Date('2026-12-17T10:00:00Z');
  const week = (resetsAt: string, status = 'allowed') => ({ sevenDay: { utilization: 0.62, resetsAt, status } });

  it('a subscription says its week, a key its cost, and an unused one is there at zero', () => {
    const rows = accountShares(
      [{ connectionId: 'key', value: 1.5, costUsd: 1.5 }, { connectionId: 'sub', value: 4, costUsd: null }],
      [conn({ id: 'key' }), conn({ id: 'sub', provider: 'claude', method: 'subscription', limits: week('2026-12-20T00:00:00Z') }), conn({ id: 'new' })],
      'en total',
      now,
    );
    expect(rows.map((r) => [r.key, r.value, r.detail])).toEqual([
      ['sub', 4, '62 % de la semana'],
      ['key', 1.5, '1,50 $ en total'],
      ['new', 0, '0,00 $ en total'],
    ]);
  });

  it('does not repeat a week that already renewed, and says one that ran out', () => {
    const detail = (limits: Connection['limits']) => accountShares([], [conn({ provider: 'claude', limits })], 'este mes', now)[0]!.detail;
    expect(detail(week('2026-12-16T00:00:00Z'))).toBe('Suscripción');
    expect(detail(week('2026-12-20T00:00:00Z', 'rejected'))).toBe('Semana agotada');
  });
});
