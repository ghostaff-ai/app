import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { agreeToAi, hasAgreedToAi, reportMessage, withdrawAiConsent } from '../src/services';
import { AI_CONSENT_VERSION } from '../src/storeRequirements';

// docs/plans/ongoing/public-release.md, items 1 and 2; the rules are the database's (store_requirements.test.sql).

const reading = (answer: { data?: unknown; error?: unknown }) => {
  const asked: unknown[] = [];
  const q = { select: () => q, eq: (...a: unknown[]) => (asked.push(a), q), maybeSingle: async () => ({ data: null, error: null, ...answer }) };
  return { client: { from: (t: string) => (asked.push(t), q) } as unknown as SupabaseClient, asked };
};
const calling = (error: unknown = null) => {
  const calls: unknown[][] = [];
  return { client: { rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error }) } as unknown as SupabaseClient, calls };
};

describe('whether a person agreed to the AI getting their data', () => {
  it('goes by their own row and today’s words', async () => {
    const now = reading({ data: { version: AI_CONSENT_VERSION } });
    expect(await hasAgreedToAi(now.client, 'ana')).toBe(true);
    expect(now.asked).toEqual(['ai_consents', ['user_id', 'ana']]);
    expect(await hasAgreedToAi(reading({ data: { version: AI_CONSENT_VERSION - 1 } }).client, 'ana')).toBe(false);
    expect(await hasAgreedToAi(reading({}).client, 'ana')).toBe(false);
  });

  it('asks nobody on a database from before it, and throws any other failure', async () => {
    expect(await hasAgreedToAi(reading({ error: { code: 'PGRST205', message: 'Could not find the table' } }).client, 'ana')).toBe(true);
    await expect(hasAgreedToAi(reading({ error: { code: '', message: 'TypeError: Network request failed' } }).client, 'ana')).rejects.toMatchObject({ code: '' });
  });

  it('keeps the words they agreed to', async () => {
    const { client, calls } = calling();
    await agreeToAi(client);
    expect(calls).toEqual([['agree_to_ai', { agreed_version: AI_CONSENT_VERSION }]]);
    await expect(agreeToAi(calling({ code: '42501' }).client)).rejects.toEqual({ code: '42501' });
  });

  it('is no once they took it back, and says so when that failed', async () => {
    expect(await hasAgreedToAi(reading({ data: { version: 0 } }).client, 'ana')).toBe(false);
    const { client, calls } = calling();
    await withdrawAiConsent(client);
    expect(calls).toEqual([['withdraw_ai_consent']]);
    await expect(withdrawAiConsent(calling({ code: '42501' }).client)).rejects.toEqual({ code: '42501' });
  });
});

it('reports a message by its id and a reason, never its words', async () => {
  const { client, calls } = calling();
  await reportMessage(client, 'm1', 'false');
  expect(calls).toEqual([['report_message', { target_message: 'm1', why: 'false' }]]);
  await expect(reportMessage(calling({ code: 'P0002' }).client, 'm1', 'other')).rejects.toEqual({ code: 'P0002' });
});
