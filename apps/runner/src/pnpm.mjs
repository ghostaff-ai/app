// `pnpm` for the agent (the image's /usr/local/bin/pnpm runs this before corepack). Corepack picks pnpm's
// version from the folder the command starts in, not the one `-C` names: an agent told to stay in the record
// and use `pnpm -C <clone>` got the newest pnpm, and a clone that pins another refuses to install (Órdago's
// Releaser, 2026-12-16). So with `-C` this names the version that folder pins; without it, it is corepack's
// own `pnpm`. The arguments and the folder it starts in are passed on as they came.
//
//   pnpm <args>  →  node /opt/runner/apps/runner/src/pnpm.mjs <args>  →  corepack pnpm[@<version>] <args>
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** pnpm's options before the command that take the next word as their value. */
const TAKES_VALUE = new Set(['-F', '--filter', '--filter-prod', '--reporter', '--loglevel', '--workspace-concurrency']);

/** The folder `-C`/`--dir` names among the options before the command, or null: after it, `-C` is the command's own. */
export function pnpmDir(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-C' || a === '--dir') return args[i + 1] ?? null;
    if (a.startsWith('--dir=')) return a.slice('--dir='.length) || null;
    if (TAKES_VALUE.has(a)) i++;
    else if (a === '--' || !a.startsWith('-')) return null;
  }
  return null;
}

/** The pnpm version the nearest package.json that names a package manager pins, going up from `dir`; null for none, or another manager. */
export function pinnedPnpm(dir) {
  for (let at = resolve(dir); ; at = dirname(at)) {
    let pin;
    try {
      pin = JSON.parse(readFileSync(join(at, 'package.json'), 'utf8')).packageManager;
    } catch (e) {
      // A broken package.json is pnpm's to report, in its own words.
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return null;
    }
    if (typeof pin === 'string') return /^pnpm@(\d[^\s]*)$/.exec(pin)?.[1] ?? null;
    if (dirname(at) === at) return null;
  }
}

function main() {
  const args = process.argv.slice(2);
  const dir = pnpmDir(args);
  const version = dir ? pinnedPnpm(dir) : null;
  const r = spawnSync('corepack', [version ? `pnpm@${version}` : 'pnpm', ...args], { stdio: 'inherit' });
  if (r.error) {
    process.stderr.write(`pnpm: ${r.error.message}\n`);
    return 1;
  }
  if (r.signal) process.kill(process.pid, r.signal);
  return r.status ?? 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main();
