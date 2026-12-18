import type { AiUsageDay, Connection } from '@ghostaff/shared';
import { shades } from '@/lib/palette';
import { modelName, monthsOf, periodWords, spendAt, sweep } from '@/lib/spend';

const row = (p: Partial<AiUsageDay>): AiUsageDay => ({
  connectionId: 'key',
  agentId: 'a1',
  day: '2026-12-01',
  model: 'claude-opus-5-5',
  uses: 1,
  failures: 0,
  tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  costUsd: 1,
  lastAt: '',
  ...p,
});
const agents = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `a${n}`, name: `Agente ${n}` }));
const aiAccounts = [{ id: 'key', kind: 'ai', provider: 'anthropic', label: 'Clave', limits: {} }] as unknown as Connection[];
const source = (rows: AiUsageDay[], month: string | null = '2026-12') => ({ rows, month, thisMonth: '2026-12', agents, aiAccounts });
const sum = (shares: { value: number }[]) => shares.reduce((t, s) => t + s.value, 0);

it('what is inside a part adds up to the part, all the way down', () => {
  const rows = [row({ costUsd: 3 }), row({ costUsd: 1, model: 'claude-haiku-5-5' }), row({ agentId: 'gone', costUsd: 2 }), row({ agentId: null, costUsd: 5 })];
  const inside = spendAt('accounts', ['key'], source(rows));
  expect(inside.shares.map((s) => [s.key, s.value])).toEqual([['none', 7], ['a1', 4]]);
  for (const part of inside.shares) expect(sum(spendAt('accounts', ['key', part.key], source(rows)).shares)).toBe(part.value);
});

it('opens «Otros» into the parts it gathered, and those open too', () => {
  const rows = [6, 5, 4, 3, 2, 1].map((costUsd, i) => row({ agentId: `a${i + 1}`, costUsd }));
  expect(spendAt('agents', [], source(rows)).shares.at(-1)).toMatchObject({ key: 'rest', value: 3 });
  expect(spendAt('agents', ['rest'], source(rows)).shares.map((s) => s.key)).toEqual(['a5', 'a6']);
  const deep = spendAt('agents', ['rest', 'a6'], source(rows));
  expect(deep.opened).toEqual(['rest', 'a6']);
  expect(deep.shares).toMatchObject([{ key: 'key', value: 1 }]);
});

it('stops where the numbers no longer hold the part, and never goes inside a model', () => {
  expect(spendAt('agents', ['a2', 'key'], source([row({})]))).toMatchObject({ level: 'agent', opened: [] });
  expect(spendAt('agents', ['a1', 'key', 'claude-opus-5-5'], source([row({})]))).toMatchObject({ level: 'model', opened: ['a1', 'key'] });
});

it('names the models as people do', () => {
  expect(['claude-opus-5-5', 'claude-opus-5', 'gpt-6.2-sol', 'claude-haiku-4-5-20251001'].map(modelName)).toEqual(['Claude Opus 5.5', 'Claude Opus 5', 'GPT-6.2 Sol', 'Claude Haiku 4.5']);
});

it('the ring grows out of the part and shrinks back into it', () => {
  const part = { from: 0.5, to: 0.75 };
  const whole = { from: 0, to: 1 };
  expect(sweep(whole, part, 'in', 0)).toEqual(part);
  expect(sweep(whole, part, 'in', 1)).toEqual(whole);
  expect(sweep(part, part, 'out', 0)).toEqual(whole);
  expect(sweep(part, part, 'out', 1)).toEqual(part);
  expect(sweep({ from: 0, to: 0.5 }, part, 'out', 0)).toBeNull();
});

it('gives what is inside a part its own shades of the part\'s colour, one alone the colour itself', () => {
  expect(new Set(shades('#5B4FD6', 5, 'light')).size).toBe(5);
  expect(shades('#5B4FD6', 1, 'dark')).toEqual(['#5B4FD6']);
  for (const s of shades('#1F9E8F', 5, 'dark')) expect(s).toMatch(/^#[0-9a-f]{6}$/);
});

it('shows one month, or every month added up', () => {
  const rows = [row({ costUsd: 3 }), row({ day: '2026-11-20', agentId: 'a2', costUsd: 1 })];
  expect(spendAt('agents', [], source(rows)).shares.map((s) => s.key)).toEqual(['a1']);
  expect(spendAt('agents', [], source(rows, '2026-11')).shares.map((s) => s.key)).toEqual(['a2']);
  expect(spendAt('agents', [], source(rows, null)).shares.map((s) => [s.key, s.value])).toEqual([['a1', 3], ['a2', 1]]);
  expect(spendAt('accounts', [], source(rows, null)).shares[0]!.detail).toBe('4,00 $ en total');
});

it('offers the months with any use, the latest first, this one always', () => {
  expect(monthsOf([row({ day: '2026-10-02' }), row({ day: '2026-11-20' }), row({ day: '2026-11-21' })], '2026-12')).toEqual(['2026-12', '2026-11', '2026-10']);
  expect(periodWords('2026-12', '2026-12')).toBe('este mes');
  expect(periodWords('2026-11', '2026-12')).toBe('en noviembre');
  expect(periodWords(null, '2026-12')).toBe('en total');
});
