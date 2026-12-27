import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { programOf } from '../src/lib';
import { build } from './build';

// What the image runs is compiled (Dockerfile), not the source: each program as Cloud Run and Claude Code start it.

let built: string;
let home: string;
beforeAll(() => {
  built = build();
  home = mkdtempSync(join(tmpdir(), 'runner-home-'));
}, 60_000);
afterAll(() => {
  for (const dir of [built, home]) rmSync(dir, { recursive: true, force: true });
});

const start = (program: string, args: string[] = [], input = '') =>
  spawnSync(process.execPath, [join(built, program), ...args], { input, encoding: 'utf8', timeout: 20_000, env: { PATH: process.env.PATH, HOME: home } });
const guard = (command: string) => start('guard.mjs', [], JSON.stringify({ tool_input: { command }, cwd: home }));

it('compiles every program the image names', () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const named = [read('Dockerfile'), read('managed-settings.json'), programOf({ ai: { provider: 'anthropic', key: 'k' } }).join(' ')]
    .flatMap((text) => text.match(/dist\/\w+\.mjs/g) ?? [])
    .map((path) => basename(path));
  expect(new Set(named)).toEqual(new Set(['main.mjs', 'harness.mjs', 'guard.mjs', 'cli.mjs']));
  for (const file of named) expect(existsSync(join(built, file)), file).toBe(true);
});

it('the guard blocks what is forbidden and lets the rest through', () => {
  expect(guard('ls -la')).toMatchObject({ status: 0, stderr: '' });
  const blocked = guard('git push --force');
  expect(blocked.status).toBe(2);
  expect(blocked.stderr).toContain('Nada de push forzado');
});

it('the runner starts as itself, not as the guard it shares code with', () => {
  const run = start('main.mjs');
  expect(run.status).toBe(1);
  expect(run.stdout + run.stderr).toContain('set GHOSTAFF_RUN, GHOSTAFF_NONCE and ENGINE_URL');
});

it('`ghostaff` answers', () => {
  const run = start('cli.mjs');
  expect(run.status).toBe(1);
  expect(run.stderr).toContain('ghostaff ejecuciones');
});
