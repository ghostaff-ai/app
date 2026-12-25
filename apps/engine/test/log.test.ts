import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The line's shape and its redaction are tested with the shared logger (packages/shared/test/log.test.ts).
describe('the engine logs only through log.ts', () => {
  const src = join(__dirname, '../src');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
    });

  it('has no console call outside log.ts', () => {
    const offenders = files(src)
      .filter((p) => !p.endsWith(`${join('src', 'log.ts')}`))
      .flatMap((p) =>
        readFileSync(p, 'utf8')
          .split('\n')
          .map((line, i) => ({ line, at: `${p.slice(src.length + 1)}:${i + 1}` }))
          .filter(({ line }) => /\bconsole\s*\.\s*[a-z]+\s*\(|\bconsole\s*\.\s*(log|info|warn|error|debug)\b/.test(line)),
      )
      .map((o) => `${o.at}: ${o.line.trim()}`);
    expect(offenders).toEqual([]);
  });
});
