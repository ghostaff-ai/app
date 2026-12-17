import { describe, expect, it } from 'vitest';
import { usedBy, usedSince, usedTogether } from '../src/usage';

const tokens = (input: number, output: number, cacheRead: number, cacheWrite: number) => ({ input, output, cacheRead, cacheWrite });
const model = (inputTokens: number, outputTokens: number, cacheReadInputTokens: number, cacheCreationInputTokens: number) => ({
  inputTokens,
  outputTokens,
  cacheReadInputTokens,
  cacheCreationInputTokens,
  costUSD: 1,
});
const result = (o: object) => JSON.stringify({ type: 'result', subtype: 'success', ...o });

describe('what a run used', () => {
  it('counts its sub-agents and every model, which the result’s own usage leaves out', () => {
    // Seen on 2026-12-10: `usage` is the last turn of the main conversation, `modelUsage` the whole session so far.
    const line = result({
      usage: { input_tokens: 1, output_tokens: 333, cache_read_input_tokens: 79_605, cache_creation_input_tokens: 832 },
      modelUsage: { 'claude-opus-5-5': model(102, 20_026, 2_840_391, 93_308), 'claude-haiku-5-5': model(18_193, 1_211, 0, 0) },
    });
    expect(usedBy(line)).toEqual({ tokens: tokens(18_295, 21_237, 2_840_391, 93_308), running: true });
  });

  it('reads our own harness’s result, which has no total per model', () => {
    expect(usedBy(result({ usage: { input_tokens: 20, output_tokens: 2 } }))).toEqual({ tokens: tokens(20, 2, 0, 0), running: false });
    expect(usedBy(result({ usage: { input_tokens: 20, output_tokens: 2 }, modelUsage: {} }))).toEqual({ tokens: tokens(20, 2, 0, 0), running: false });
  });

  it('reads nothing from other lines', () => {
    expect(usedBy(JSON.stringify({ type: 'assistant', usage: { input_tokens: 1 } }))).toBeNull();
    expect(usedBy(result({}))).toBeNull();
    expect(usedBy('not json')).toBeNull();
    expect(usedBy('null')).toBeNull();
  });
});

describe('a session that carries on', () => {
  const first = { tokens: tokens(10, 100, 1000, 50), running: true };
  const later = { tokens: tokens(15, 180, 1900, 60), running: true };

  it('does not count twice what Claude Code’s running total already holds', () => {
    expect(usedTogether(first, later)).toEqual(later);
    expect(usedSince(first, later)).toEqual(tokens(5, 80, 900, 10));
  });

  it('adds up results that each count only themselves', () => {
    const a = { tokens: tokens(10, 1, 0, 0), running: false };
    const b = { tokens: tokens(20, 2, 0, 0), running: false };
    expect(usedTogether(a, b)).toEqual({ tokens: tokens(30, 3, 0, 0), running: false });
    expect(usedSince(a, b)).toEqual(b.tokens);
  });

  it('takes a total that started again from zero as new use', () => {
    const fresh = { tokens: tokens(3, 20, 100, 5), running: true };
    expect(usedTogether(first, fresh)).toEqual({ tokens: tokens(13, 120, 1100, 55), running: true });
    expect(usedSince(first, fresh)).toEqual(fresh.tokens);
  });

  it('keeps the one there is', () => {
    expect(usedTogether(first, null)).toEqual(first);
    expect(usedTogether(null, later)).toEqual(later);
    expect(usedSince(null, later)).toEqual(later.tokens);
    expect(usedSince(first, null)).toBeNull();
  });
});
