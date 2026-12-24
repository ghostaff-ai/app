// What an AI account used and how close a subscription is to its limits
// (docs/decisions/multiple-ai-accounts.md). Shared by the engine, which
// records it, the runner, which reads it from Claude Code, and the app, which
// shows it on each account's card.

/** One of a Claude plan's usage windows, as Claude Code reports it. */
export interface LimitWindow {
  /** 0 to 1: how much of the window is used. */
  utilization: number | null;
  /** When the window starts again (ISO). */
  resetsAt: string | null;
  /** `allowed`, `allowed_warning` (close to the limit) or `rejected` (at it). */
  status: string | null;
}

/** A subscription's limits: the 5-hour window and the week. */
export interface Limits {
  fiveHour?: LimitWindow;
  sevenDay?: LimitWindow;
  /** When Claude Code last reported them (ISO). */
  readAt?: string;
}

/** Tokens one reply or run used, as the provider counted them. */
export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const NO_TOKENS: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length <= 40 ? v : null);

export function addTokens(a: TokenUsage, b: TokenUsage): TokenUsage {
  return { input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite };
}

/** An Anthropic `usage` object (the Messages API's, or Claude Code's `result` event's) as TokenUsage. */
export function tokensFromUsage(usage: unknown): TokenUsage {
  const u = (usage ?? {}) as Record<string, unknown>;
  return {
    input: num(u.input_tokens),
    output: num(u.output_tokens),
    cacheRead: num(u.cache_read_input_tokens),
    cacheWrite: num(u.cache_creation_input_tokens),
  };
}

function windowOf(w: unknown): LimitWindow | undefined {
  if (!w || typeof w !== 'object') return undefined;
  const x = w as Record<string, unknown>;
  const resets = numOrNull(x.resetsAt);
  return {
    utilization: numOrNull(x.utilization),
    resetsAt: resets === null ? null : new Date(resets * 1000).toISOString(),
    status: str(x.status),
  };
}

/**
 * The limits in one of Claude Code's `rate_limit_event` lines (stream-json),
 * or null when the line is not one. Seen on 2026-11-22:
 * `{"type":"rate_limit_event","rate_limit_info":{"status":…,"rateLimitType":"seven_day","utilization":0.98,
 * "resetsAt":1795582800,"unifiedWindows":{"five_hour":{"utilization":0.63,"resetsAt":…,"status":"allowed"},"seven_day":{…}}}}`.
 */
export function limitsFromEvent(event: unknown, now: Date = new Date()): Limits | null {
  const e = (event ?? {}) as Record<string, unknown>;
  if (e.type !== 'rate_limit_event' || !e.rate_limit_info || typeof e.rate_limit_info !== 'object') return null;
  const info = e.rate_limit_info as Record<string, unknown>;
  const windows = (info.unifiedWindows ?? {}) as Record<string, unknown>;
  const limits: Limits = { readAt: now.toISOString() };
  const five = windowOf(windows.five_hour);
  const seven = windowOf(windows.seven_day);
  if (five) limits.fiveHour = five;
  if (seven) limits.sevenDay = seven;
  // Without the windows, the one the event is about.
  if (!five && info.rateLimitType === 'five_hour') limits.fiveHour = windowOf(info);
  if (!seven && info.rateLimitType === 'seven_day') limits.sevenDay = windowOf(info);
  return limits.fiveHour || limits.sevenDay ? limits : null;
}

/** Later limits over earlier ones, window by window. */
export function mergeLimits(earlier: Limits | null | undefined, later: Limits | null | undefined): Limits | null {
  if (!later) return earlier ?? null;
  if (!earlier) return later;
  return { ...earlier, ...later, fiveHour: later.fiveHour ?? earlier.fiveHour, sevenDay: later.sevenDay ?? earlier.sevenDay };
}

/** Whether a subscription is at a limit that has not reset yet: the engine skips it while others can answer. */
export function atLimit(limits: Limits | null | undefined, now: Date = new Date()): boolean {
  return [limits?.fiveHour, limits?.sevenDay].some(
    (w) => w?.status === 'rejected' && (!w.resetsAt || new Date(w.resetsAt).getTime() > now.getTime()),
  );
}

/**
 * How an organisation's AI accounts are picked (multiple-ai-accounts.md, decision 2):
 * `order`, the owner's order, moving on only on a failure or a limit; `most_left`,
 * the Claude subscription that would lose the most of its weekly use at its reset
 * first (weeklyUseScore), with keys and Google Cloud after the subscriptions unless the
 * owner lists one above all of them.
 */
export const AI_PICKS = ['order', 'most_left'] as const;
export type AiPick = (typeof AI_PICKS)[number];

/** A stored pick, read tolerantly: anything unknown is the owner's order. */
export const aiPickFrom = (v: unknown): AiPick => (v === 'most_left' ? 'most_left' : 'order');

const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * 24 * HOUR_MS;
/** The shortest time to a reset the score divides by: a reset a minute away or less counts as a minute. */
const MIN_HOURS = 1 / 60;

/**
 * A window as it stands now, from a reading that may be old (we only learn an
 * account's limits when it is used): once its reset has passed it started again
 * empty and unlimited, and resets whole periods after the stored time.
 */
export function freshWindow(w: LimitWindow, periodMs: number, now: Date): LimitWindow {
  if (!w.resetsAt) return w;
  const at = Date.parse(w.resetsAt);
  if (!Number.isFinite(at) || at > now.getTime()) return w;
  const periods = Math.floor((now.getTime() - at) / periodMs) + 1;
  return { utilization: 0, resetsAt: new Date(at + periods * periodMs).toISOString(), status: null };
}

/**
 * Álvaro's score for a Claude subscription (2026-11-30): the share of its weekly
 * limit left, over the hours until that limit resets. The highest goes first:
 * it spends first what would otherwise be lost at the reset. A reading whose
 * reset has passed counts as a fresh week (freshWindow); no reading, or one
 * without a reset time it can read, as a whole week left with a whole week to go; an
 * unknown utilization as nothing used.
 */
export function weeklyUseScore(limits: Limits | null | undefined, now: Date = new Date()): number {
  const stored = limits?.sevenDay;
  const week = stored?.resetsAt ? freshWindow(stored, WEEK_MS, now) : { utilization: stored?.utilization ?? 0, resetsAt: null };
  const left = Math.min(1, Math.max(0, 1 - (week.utilization ?? 0)));
  const resetsAt = week.resetsAt ? Date.parse(week.resetsAt) : NaN;
  const hours = Number.isFinite(resetsAt) ? (resetsAt - now.getTime()) / HOUR_MS : WEEK_MS / HOUR_MS;
  return left / Math.max(hours, MIN_HOURS);
}

/** The limits as the database keeps them (`connections.limits`, snake_case). */
export function limitsToRow(l: Limits): Record<string, unknown> {
  const w = (x?: LimitWindow) => (x ? { utilization: x.utilization, resets_at: x.resetsAt, status: x.status } : undefined);
  return JSON.parse(JSON.stringify({ five_hour: w(l.fiveHour), seven_day: w(l.sevenDay), read_at: l.readAt }));
}

export function limitsFromRow(row: unknown): Limits {
  const r = (row ?? {}) as Record<string, unknown>;
  const w = (x: unknown): LimitWindow | undefined => {
    if (!x || typeof x !== 'object') return undefined;
    const y = x as Record<string, unknown>;
    return { utilization: numOrNull(y.utilization), resetsAt: typeof y.resets_at === 'string' ? y.resets_at : null, status: str(y.status) };
  };
  const out: Limits = {};
  const five = w(r.five_hour);
  const seven = w(r.seven_day);
  if (five) out.fiveHour = five;
  if (seven) out.sevenDay = seven;
  if (typeof r.read_at === 'string') out.readAt = r.read_at;
  return out;
}

/**
 * List prices, US dollars per million tokens (Anthropic, 2026-11-03). Cache
 * writes at 1.25× input (5-minute cache), reads at 0.1× unless the model says. Google Cloud bills
 * Claude at its own, similar prices: on a Vertex account this is an estimate.
 */
const PRICES: Record<string, { input: number; output: number; cacheRead?: number }> = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  // OpenAI (2026-12-16), its short-context prices: a request past 272,000 tokens costs more than this says.
  'gpt-6.3-astra': { input: 8, output: 40, cacheRead: 0.4 },
  'gpt-6.2-sol': { input: 2, output: 10, cacheRead: 0.1 },
  'gpt-6.1-terra': { input: 1, output: 5, cacheRead: 0.05 },
  'gpt-6-luna': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

/** What Anthropic and OpenAI both charge for each web search, in dollars, apart from what it reads (2026-12-24). */
export const WEB_SEARCH_USD = 0.01;

/** What the tokens cost at list price, in dollars; null for a model we have no price for. */
export function estimateCostUsd(model: string, t: TokenUsage): number | null {
  const p = PRICES[model.replace(/@.*$/, '')];
  if (!p) return null;
  const perToken = (perMillion: number) => perMillion / 1_000_000;
  const cost =
    t.input * perToken(p.input) + t.cacheWrite * perToken(p.input * 1.25) + t.cacheRead * perToken(p.cacheRead ?? p.input * 0.1) + t.output * perToken(p.output);
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** One line of `ai_usage_by_model`: one account, agent, day and model. */
export interface AiUsageDay {
  connectionId: string;
  agentId: string | null;
  /** `YYYY-MM-DD`, Madrid. */
  day: string;
  /** Null when the call never said (a refused one). */
  model: string | null;
  uses: number;
  failures: number;
  tokens: TokenUsage;
  costUsd: number | null;
  lastAt: string;
}

/** One account's usage over the days asked for. */
export interface AiUsageSummary {
  uses: number;
  failures: number;
  /** Every token, cached ones included. */
  tokens: number;
  costUsd: number | null;
  lastAt: string | null;
  /** Per day, oldest first, only days with something. */
  byDay: { day: string; uses: number; tokens: number }[];
  /** Per agent, most used first; `null` is work no agent did (a removed one). */
  byAgent: { agentId: string | null; uses: number; tokens: number }[];
}

const allTokens = (t: TokenUsage) => t.input + t.output + t.cacheRead + t.cacheWrite;

/** The days of one account added up, for its card and its page. */
export function summarizeUsage(rows: readonly AiUsageDay[], connectionId: string): AiUsageSummary {
  const mine = rows.filter((r) => r.connectionId === connectionId);
  const days = new Map<string, { uses: number; tokens: number }>();
  const agents = new Map<string | null, { uses: number; tokens: number }>();
  let cost: number | null = null;
  let lastAt: string | null = null;
  for (const r of mine) {
    const t = allTokens(r.tokens);
    const d = days.get(r.day) ?? { uses: 0, tokens: 0 };
    days.set(r.day, { uses: d.uses + r.uses, tokens: d.tokens + t });
    const a = agents.get(r.agentId) ?? { uses: 0, tokens: 0 };
    agents.set(r.agentId, { uses: a.uses + r.uses, tokens: a.tokens + t });
    if (r.costUsd !== null) cost = (cost ?? 0) + r.costUsd;
    if (r.uses > 0 && (!lastAt || r.lastAt > lastAt)) lastAt = r.lastAt;
  }
  return {
    uses: mine.reduce((s, r) => s + r.uses, 0),
    failures: mine.reduce((s, r) => s + r.failures, 0),
    tokens: mine.reduce((s, r) => s + allTokens(r.tokens), 0),
    costUsd: cost,
    lastAt,
    byDay: [...days].map(([day, v]) => ({ day, ...v })).sort((a, b) => a.day.localeCompare(b.day)),
    byAgent: [...agents].map(([agentId, v]) => ({ agentId, ...v })).sort((a, b) => b.uses - a.uses || b.tokens - a.tokens),
  };
}

/** The month it is in Madrid, `YYYY-MM`: the one `ai_usage_by_model`'s days are counted in. */
export const madridMonth = (now: Date = new Date()): string => now.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }).slice(0, 7);

/**
 * Where the organisation's AI went in one month, or in all of them, for Empresa's chart (empresa-sections.md, decision 2).
 * Every use is valued at list price, a subscription's included, so agents and accounts compare on one
 * measure; the value is only for proportions, never shown as money spent.
 */
export interface SpendUse {
  byAgent: { agentId: string | null; value: number }[];
  /** `costUsd` is what a key or Google Cloud cost (estimated at list price); null for a subscription. */
  byAccount: { connectionId: string; value: number; costUsd: number | null }[];
  /** `model` is null for a key's use that never said which. */
  byModel: { model: string | null; value: number }[];
  /** Uses of a model we have no price for: in no share. */
  unpriced: number;
}

/** The rows of one month (`YYYY-MM`), or of every month when it is null, added up, the most first. */
export function spendUse(rows: readonly AiUsageDay[], month: string | null): SpendUse {
  const agents = new Map<string | null, number>();
  const accounts = new Map<string, { value: number; costUsd: number | null }>();
  const models = new Map<string | null, number>();
  let unpriced = 0;
  for (const r of rows) {
    if (month !== null && !r.day.startsWith(`${month}-`)) continue;
    const price = r.costUsd ?? (r.model ? estimateCostUsd(r.model, r.tokens) : null);
    if (price === null && allTokens(r.tokens) > 0) unpriced += r.uses;
    const value = price ?? 0;
    const account = accounts.get(r.connectionId) ?? { value: 0, costUsd: null };
    accounts.set(r.connectionId, {
      value: account.value + value,
      costUsd: r.costUsd === null ? account.costUsd : (account.costUsd ?? 0) + r.costUsd,
    });
    if (value > 0) {
      agents.set(r.agentId, (agents.get(r.agentId) ?? 0) + value);
      // The same model through Google Cloud carries a version after an «@» (estimateCostUsd).
      const model = r.model?.replace(/@.*$/, '') ?? null;
      models.set(model, (models.get(model) ?? 0) + value);
    }
  }
  return {
    byAgent: [...agents].map(([agentId, value]) => ({ agentId, value })).sort((a, b) => b.value - a.value),
    byAccount: [...accounts].map(([connectionId, v]) => ({ connectionId, ...v })).sort((a, b) => b.value - a.value),
    byModel: [...models].map(([model, value]) => ({ model, value })).sort((a, b) => b.value - a.value),
    unpriced,
  };
}

/**
 * A monthly credit on an API key that is lost unused at its renewal, such as the one a Claude Team plan grants
 * (own-harness.md, «The Claude Team plan's API credit»): `usd` a month, renewed at `renewsAt` and the same day
 * and time of every month after (UTC; a day the month lacks is its last). Our own count of what the key spent is
 * `usedUsd`; it misses what other users of the same credit spend.
 */
export interface ApiCredit {
  usd: number;
  renewsAt: string;
  usedUsd: number;
}

/** `at` moved by whole months, UTC, the day kept or the month's last. */
function addMonths(at: Date, months: number): Date {
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(at.getUTCDate(), last), at.getUTCHours(), at.getUTCMinutes(), at.getUTCSeconds()));
}

/** The month of a credit `now` falls in: from its last renewal to its next. */
export function creditPeriod(renewsAt: string, now: Date): { start: Date; end: Date } {
  const anchor = new Date(renewsAt);
  if (!Number.isFinite(anchor.getTime())) throw new Error(`a credit's renewal is not a time: ${renewsAt}`);
  let k = (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + (now.getUTCMonth() - anchor.getUTCMonth());
  while (addMonths(anchor, k).getTime() > now.getTime()) k -= 1;
  while (addMonths(anchor, k + 1).getTime() <= now.getTime()) k += 1;
  return { start: addMonths(anchor, k), end: addMonths(anchor, k + 1) };
}

/** How a credit stands now, as shares of it: `used`, what it spent; `budget`, how much of its month has gone by. */
export function creditPace(credit: ApiCredit, now: Date): { used: number; budget: number } {
  const { start, end } = creditPeriod(credit.renewsAt, now);
  const budget = (now.getTime() - start.getTime()) / (end.getTime() - start.getTime());
  return { used: credit.usd > 0 ? credit.usedUsd / credit.usd : 1, budget };
}
