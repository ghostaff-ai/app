import { type Agent, type AiUsageDay, type Connection, spendUse } from '@ghostaff/shared';
import { accountShares, agentShares } from '@/lib/connections';
import { monthName } from '@/lib/format';
import { foldShares, MAX_SHARES, type Share } from '@/lib/shares';

// What is inside a part of Empresa's ring (empresa-sections.md, decision 5): an agent opens into the
// accounts it uses and an account into the agents that use it, and each of those into its models.
// «Otros» opens into the parts it gathered. The same rows serve every level, of one month or of all.

export type SpendSide = 'agents' | 'accounts';
type Level = 'agent' | 'account' | 'model';
const LEVELS: Record<SpendSide, readonly Level[]> = {
  agents: ['agent', 'account', 'model'],
  accounts: ['account', 'agent', 'model'],
};
const REST = 'rest';

export interface SpendLevel {
  level: Level;
  shares: Share[];
  /** The parts opened to get here, the outermost first: `path`, cut where the numbers no longer hold it. */
  opened: string[];
  unpriced: number;
}

interface Source {
  rows: readonly AiUsageDay[];
  /** The month shown, `YYYY-MM`, or null for all of them. */
  month: string | null;
  /** This month, which is said «este mes». */
  thisMonth: string;
  agents: readonly Pick<Agent, 'id' | 'name'>[];
  aiAccounts: readonly Connection[];
}

/** Whether this part opens: it holds something, and a model has nothing smaller. */
export const opens = (level: Level, share: Share) => share.value > 0 && (level !== 'model' || share.key === REST);

/** The ring at the end of `path`, the keys of the parts opened one after another. */
export function spendAt(side: SpendSide, path: readonly string[], source: Source): SpendLevel {
  const levels = LEVELS[side];
  let rows = source.rows;
  let depth = 0;
  let skipped = 0;
  const opened: string[] = [];
  const here = () => {
    const use = spendUse(rows, source.month);
    const all = sharesOf(levels[depth]!, use, source, depth > 0).slice(skipped);
    return { level: levels[depth]!, shares: foldShares(all), opened, unpriced: use.unpriced };
  };
  let at = here();
  for (const key of path) {
    const share = at.shares.find((s) => s.key === key);
    if (!share || !opens(at.level, share)) break;
    opened.push(key);
    if (key === REST) skipped += MAX_SHARES - 1;
    else {
      const level = at.level;
      rows = rows.filter((r) => isIn(level, key, r, source.agents));
      depth += 1;
      skipped = 0;
    }
    at = here();
  }
  return at;
}

function sharesOf(level: Level, use: ReturnType<typeof spendUse>, { agents, aiAccounts, month, thisMonth }: Source, inside: boolean): Share[] {
  if (level === 'agent') return agentShares(use.byAgent, agents);
  if (level === 'model') return use.byModel.map((m) => ({ key: m.model ?? 'none', name: m.model ? modelName(m.model) : 'Modelo sin identificar', value: m.value }));
  const accounts = accountShares(use.byAccount, aiAccounts, periodWords(month, thisMonth));
  if (!inside) return accounts;
  // Inside an agent: only the accounts it used, and a subscription's week is everyone's, not its own.
  const subscriptions = new Set(aiAccounts.filter((a) => a.provider === 'claude').map((a) => a.id));
  return accounts.filter((s) => s.value > 0).map((s) => (subscriptions.has(s.key) ? { ...s, detail: 'Suscripción' } : s));
}

/** How a key's cost says when: «este mes», «en noviembre», «en total». */
export function periodWords(month: string | null, thisMonth: string): string {
  if (month === null) return 'en total';
  return month === thisMonth ? 'este mes' : `en ${monthName(month)}`;
}

/** The months with any use, the latest first, this month always among them. */
export function monthsOf(rows: readonly AiUsageDay[], thisMonth: string): string[] {
  return [...new Set([thisMonth, ...rows.map((r) => r.day.slice(0, 7))])].sort().reverse();
}

function isIn(level: Level, key: string, row: AiUsageDay, agents: Source['agents']): boolean {
  if (level === 'account') return row.connectionId === key;
  // «Sin agente» also holds what an agent no longer in the list did (agentShares).
  return key === 'none' ? !agents.some((a) => a.id === row.agentId) : row.agentId === key;
}

/** «claude-opus-5-5» as «Claude Opus 5.5», «gpt-6.2-sol» as «GPT-6.2 Sol». */
export function modelName(id: string): string {
  return id
    .replace(/-\d{8}$/, '')
    .replace(/(\d)-(?=\d)/g, '$1.')
    .split('-')
    .map((w) => (w === 'gpt' ? 'GPT' : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/^GPT /, 'GPT-');
}

/** An arc of the ring, as parts of the whole turn. */
export interface Arc {
  from: number;
  to: number;
}

/**
 * Where an arc is while the ring opens a part or goes back, `t` from 0 to 1. Going in, the inner ring
 * grows out of the part it was in (`part`); going out, that part shrinks back to its place and the
 * others come in around it. Null while it is out of the ring.
 */
export function sweep(arc: Arc, part: Arc, way: 'in' | 'out', t: number): Arc | null {
  const size = part.to - part.from;
  const start = way === 'in' ? (x: number) => part.from + x * size : (x: number) => (x - part.from) / size;
  const now = (x: number) => Math.min(1, Math.max(0, start(x) + (x - start(x)) * t));
  const from = now(arc.from);
  const to = now(arc.to);
  return to > from ? { from, to } : null;
}
