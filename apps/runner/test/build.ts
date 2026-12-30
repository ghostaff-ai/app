import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The runner's programs compiled as its image compiles them (`pnpm build`), into a folder of the test's own. */
export function build(): string {
  const dir = mkdtempSync(join(tmpdir(), 'runner-build-'));
  execFileSync('pnpm', ['build', `--outdir=${dir}`], { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' });
  return dir;
}
