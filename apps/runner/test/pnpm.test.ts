import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain node, no types: the image runs it without tsx.
import { pinnedPnpm, pnpmDir } from '../src/pnpm.mjs';

const WRAPPER = join(__dirname, '../src/pnpm.mjs');

/** A clone that pins pnpm, with a package inside that does not, beside a folder that pins nothing. */
function folders(pin: string) {
  // Resolved, as the shell's $PWD is: on a Mac the temporary folder is /var/…, a link to /private/var/….
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'pnpm-')));
  const clone = join(root, 'clone');
  const pkg = join(clone, 'packages/shared');
  const record = join(root, 'record');
  mkdirSync(pkg, { recursive: true });
  mkdirSync(record);
  writeFileSync(join(clone, 'package.json'), JSON.stringify({ packageManager: pin }));
  writeFileSync(join(pkg, 'package.json'), '{}');
  return { root, clone, pkg, record };
}

describe('the pnpm an agent gets', () => {
  it('finds the folder in every form pnpm takes before the command, and not after it', () => {
    expect(pnpmDir(['-C', '/a', 'install'])).toBe('/a');
    expect(pnpmDir(['-s', '--filter', 'x', '--dir', '/a', 'build'])).toBe('/a');
    expect(pnpmDir(['--dir=/a', 'install'])).toBe('/a');
    expect(pnpmDir(['exec', 'make', '-C', '/a'])).toBeNull();
    expect(pnpmDir(['--', '-C', '/a'])).toBeNull();
    expect(pnpmDir(['-C'])).toBeNull();
    expect(pnpmDir([])).toBeNull();
  });

  it('reads the pin of the clone, also from a package inside it', () => {
    const f = folders('pnpm@10.24.0+sha512.abc');
    expect(pinnedPnpm(f.clone)).toBe('10.24.0+sha512.abc');
    expect(pinnedPnpm(f.pkg)).toBe('10.24.0+sha512.abc');
    expect(pinnedPnpm(join(f.root, 'missing'))).toBeNull();
    expect(pinnedPnpm(folders('yarn@4.0.0').clone)).toBeNull();
    writeFileSync(join(f.pkg, 'package.json'), '{broken');
    expect(pinnedPnpm(f.pkg)).toBeNull();
  });

  it('asks corepack for that version from another folder, and passes the rest and the exit code on', () => {
    const f = folders('pnpm@10.24.0');
    const bin = join(f.root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'corepack'), '#!/bin/sh\necho "$PWD"\nprintf "%s\\n" "$@"\nexit 7\n');
    chmodSync(join(bin, 'corepack'), 0o755);
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [WRAPPER, ...args], { cwd: f.record, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` } });
      return { status: r.status, lines: r.stdout.trim().split('\n').slice(1), cwd: r.stdout.split('\n')[0] };
    };
    expect(run('-C', f.clone, 'run', 'a b')).toEqual({ status: 7, lines: ['pnpm@10.24.0', '-C', f.clone, 'run', 'a b'], cwd: f.record });
    expect(run('install').lines).toEqual(['pnpm', 'install']);
  });
});
