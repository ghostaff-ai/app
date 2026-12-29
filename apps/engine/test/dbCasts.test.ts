import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// packages/shared/src/db.ts: the services read rows with rowsAs and rowAs, which the schema checks. Here, and not beside
// them, because packages/shared has no Node to read its own files with.

describe('the shared services', () => {
  it('read no rows by supabase-js’s own casts, which hide a column that is gone', () => {
    const src = fileURLToPath(new URL('../../../packages/shared/src', import.meta.url));
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && f !== 'db.ts');
    expect(files.length).toBeGreaterThan(20);
    const casts = files.filter((f) => /\.(returns|overrideTypes|maybeSingle|single)</.test(readFileSync(`${src}/${f}`, 'utf8')));
    expect(casts, 'use rowsAs<T>()(data) or rowAs<T>()(data) from packages/shared/src/db.ts').toEqual([]);
  });
});
