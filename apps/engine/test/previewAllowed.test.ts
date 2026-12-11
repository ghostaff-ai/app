import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { previewAllowed } from '../src/connections';

/** A client whose organizations query answers `result`, recording what it was asked. */
function fake(result: { data: unknown; error?: unknown }) {
  const asked: string[] = [];
  const client = {
    from: (table: string) => ({
      select: (cols: string) => ({
        eq: (col: string, val: string) => ({
          maybeSingle: async () => {
            asked.push(`${table}.${cols} where ${col}=${val}`);
            return { error: null, ...result };
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return { client, asked };
}

describe('previewAllowed', () => {
  it('is true when the organisation lists the provider', async () => {
    const { client, asked } = fake({ data: { preview_connectors: ['banco', 'traderepublic'] } });
    expect(await previewAllowed(client, 'org-1', 'banco')).toBe(true);
    expect(asked).toEqual(['organizations.preview_connectors where id=org-1']);
  });

  it('is false when it lists others, none, or the organisation is not there', async () => {
    expect(await previewAllowed(fake({ data: { preview_connectors: ['banco'] } }).client, 'o', 'myinvestor')).toBe(false);
    expect(await previewAllowed(fake({ data: { preview_connectors: [] } }).client, 'o', 'banco')).toBe(false);
    expect(await previewAllowed(fake({ data: null }).client, 'o', 'banco')).toBe(false);
  });

  it('throws when the read fails, so a failure is never taken as a yes or a quiet no', async () => {
    await expect(previewAllowed(fake({ data: null, error: new Error('boom') }).client, 'o', 'banco')).rejects.toThrow('boom');
  });
});
