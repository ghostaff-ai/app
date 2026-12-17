// What a run used, counted whole. Claude Code's `result` has two counts: `usage` is the main conversation's
// last stretch alone, without its sub-agents and without what came before a background task woke it; `modelUsage`
// is every model's, sub-agents included, since the session began. The second is a running total that the session
// file carries along, so a session resumed here or in another execution starts from what it had already used.
// Our own harness's `result` has only `usage`, and it counts that one process.
import { addTokens, NO_TOKENS, type TokenUsage, tokensFromUsage } from '@ghostaff/shared';

export interface Used {
  tokens: TokenUsage;
  /** Whether it is the session's running total (`modelUsage`), which holds what earlier results said. */
  running: boolean;
}

const FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'] as const;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** What a stream-json `result` line says was used; null on any other line, or when it does not say. */
export function usedBy(line: string): Used | null {
  let e: unknown;
  try {
    e = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(e) || e.type !== 'result') return null;
  const models = isObject(e.modelUsage) ? Object.values(e.modelUsage).filter(isObject) : [];
  if (models.length) {
    const tokens = models
      .map((m) =>
        tokensFromUsage({
          input_tokens: m.inputTokens,
          output_tokens: m.outputTokens,
          cache_read_input_tokens: m.cacheReadInputTokens,
          cache_creation_input_tokens: m.cacheCreationInputTokens,
        }),
      )
      .reduce(addTokens, NO_TOKENS);
    return { tokens, running: true };
  }
  return isObject(e.usage) ? { tokens: tokensFromUsage(e.usage), running: false } : null;
}

/** Whether `later` already holds `earlier`: a running total that did not start again from zero. */
const holds = (later: Used, earlier: Used) => later.running && FIELDS.every((f) => later.tokens[f] >= earlier.tokens[f]);

/** What one result and a later one of the same session add up to. */
export function usedTogether(earlier: Used | null, later: Used | null): Used | null {
  if (!earlier || !later) return later ?? earlier;
  return holds(later, earlier) ? later : { tokens: addTokens(earlier.tokens, later.tokens), running: later.running };
}

/** What `later` used that `earlier`, already reported by another execution, did not. */
export function usedSince(earlier: Used | null, later: Used | null): TokenUsage | null {
  if (!later) return null;
  if (!earlier || !holds(later, earlier)) return later.tokens;
  const t = { ...NO_TOKENS };
  for (const f of FIELDS) t[f] = later.tokens[f] - earlier.tokens[f];
  return t;
}

/** What a paused run had used, as its saved state's manifest keeps it; null when it does not say. */
export function usedFrom(v: unknown): Used | null {
  if (!isObject(v) || typeof v.running !== 'boolean' || !isObject(v.tokens)) return null;
  const t = v.tokens;
  if (!FIELDS.every((f) => Number.isSafeInteger(t[f]) && (t[f] as number) >= 0)) return null;
  return { tokens: { input: t.input, output: t.output, cacheRead: t.cacheRead, cacheWrite: t.cacheWrite } as TokenUsage, running: v.running };
}

/** Tokens as the engine reads them in a report (`tokensFromUsage`). */
export const asUsage = (t: TokenUsage) => ({
  input_tokens: t.input,
  output_tokens: t.output,
  cache_read_input_tokens: t.cacheRead,
  cache_creation_input_tokens: t.cacheWrite,
});
