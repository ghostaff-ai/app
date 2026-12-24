import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

/** The folders of shared the image leaves out (apps/runner/Dockerfile.dockerignore). */
const leftOut = read('apps/runner/Dockerfile.dockerignore')
  .split('\n')
  .filter((line) => line.startsWith('packages/'));

function resolveImport(from: string, specifier: string): string | null {
  const workspace = /^@ghostaff\/(\w+)(\/.*)?$/.exec(specifier);
  if (workspace) {
    const folder = `packages/${workspace[1]}`;
    const pkg = JSON.parse(read(`${folder}/package.json`)) as { main: string; exports?: Record<string, string> };
    const entry = workspace[2] ? pkg.exports?.[`.${workspace[2]}`] : pkg.main;
    if (!entry) throw new Error(`${from}: ${specifier} is not exported`);
    return join(folder, entry);
  }
  if (!specifier.startsWith('.')) return null;
  const base = join(dirname(from), specifier);
  const file = [base, `${base}.ts`, `${base}/index.ts`, base.replace(/\.js$/, '.ts')].find(
    (path) => /\.\w+$/.test(path) && existsSync(join(root, path)),
  );
  if (!file) throw new Error(`${from}: ${specifier} not found`);
  return file;
}

/** Every file of ours the runner's source loads, itself included; types vanish at run time. */
function loaded(): Set<string> {
  const seen = new Set<string>();
  const queue = readdirSync(join(root, 'apps/runner/src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(ts|mjs)$/.test(file))
    .map((file) => join('apps/runner/src', file));
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(ts|mjs|js)$/.test(file)) continue;
    const imports = read(file).matchAll(
      /^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm,
    );
    for (const [, fixed, dynamic] of imports) {
      const next = resolveImport(file, (fixed ?? dynamic)!);
      if (next) queue.push(next);
    }
  }
  return seen;
}

it('the runner loads nothing its image leaves out', () => {
  expect(leftOut.length).toBeGreaterThan(0);
  for (const folder of leftOut) expect(existsSync(join(root, folder)), folder).toBe(true);
  const files = [...loaded()];
  // The walk reaches shared and the harness, or it would prove nothing.
  expect(files).toContain('packages/shared/src/models/index.ts');
  expect(files).toContain('packages/harness/src/openai.ts');
  expect(files.filter((file) => leftOut.some((folder) => file.startsWith(`${folder}/`)))).toEqual([]);
});
