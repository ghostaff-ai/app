import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// apps/sync moves to Db as the engine does (docs/plans/ongoing/harvest-generated-db-types.md, and the engine's own guard,
// apps/engine/test/dbCasts.test.ts): a file that takes a Db reads its rows with rowsAs and rowAs, which the schema checks.
describe('the sync’s files that take a Db', () => {
  it('read no rows by supabase-js’s own casts, which hide a column that is gone', () => {
    const src = fileURLToPath(new URL('../src', import.meta.url));
    const moved = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /\bDb\b[^;]*from '@ghostaff\/shared\/services'/.test(readFileSync(`${src}/${f}`, 'utf8')));
    expect(moved).toContain('cli.ts');
    const casts = moved.filter((f) => /\.(returns|overrideTypes|maybeSingle|single)</.test(readFileSync(`${src}/${f}`, 'utf8')));
    expect(casts, 'use rowsAs<T>()(data) or rowAs<T>()(data) from @ghostaff/shared/services').toEqual([]);
  });
});
