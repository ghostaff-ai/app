import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { previewAllowed } from '../src/connections';

/** A client whose organizations query answers `result`. */
function fake(result: { data: unknown; error?: unknown }) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            return { error: null, ...result };
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

// The read itself is covered on Postgres (previewAllowed.db.test.ts); here only what a failing read does.
describe('previewAllowed', () => {
  it('throws when the read fails, so a failure is never taken as a yes or a quiet no', async () => {
    await expect(previewAllowed(fake({ data: null, error: new Error('boom') }), 'o', 'banco')).rejects.toThrow('boom');
  });
});
