import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { UNDO_SECONDS } from '@ghostaff/shared';
import { HAND_OVER_SECONDS } from '@ghostaff/shared/record';

// How long an answer can be taken back is written twice: here, for the app and the sync, and in the database, which refuses it.
const migrations = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));

describe('the seconds to take an answer back', () => {
  it('are those the newest unanswer_decision allows', () => {
    const bodies = readdirSync(migrations)
      .sort()
      .flatMap((f) => /create or replace function public\.unanswer_decision[\s\S]*?\$\$;/.exec(readFileSync(join(migrations, f), 'utf8'))?.[0] ?? []);
    expect(/d\.answered_at <= now\(\) - interval '(\d+) seconds'/.exec(bodies.at(-1)!)?.[1]).toBe(String(UNDO_SECONDS));
  });

  it('are over before a sync hands the answer to the agent', () => {
    expect(HAND_OVER_SECONDS).toBeGreaterThan(UNDO_SECONDS);
  });
});
