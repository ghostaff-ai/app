// Runs a command without blocking the runner's event loop. The runner serves the run's repo tokens to
// git's credential helper from its own process (tokens.ts, serveTokens), so a command that may ask
// for it (a clone, a fetch, a push) must never run with spawnSync: the helper's request would wait,
// unanswered, until it times out, and git would go on without credentials (beta, 2026-11-24).

import { spawn, type SpawnOptions } from 'node:child_process';

/** Resolves when `command` exits 0; rejects with its exit code or signal otherwise. */
export function run(command: string, args: string[], opts: SpawnOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'], ...opts });
    child.on('error', reject);
    child.on('close', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`${[command, args[0]].filter(Boolean).join(' ')} failed (${code ?? signal})`)),
    );
  });
}

/**
 * Like `run`, and resolves with what the command printed, trimmed. `input` goes to its stdin; `limit` is the most
 * it keeps of what it printed, and more than that fails it when `exact` (a list that must be whole).
 */
export function output(
  command: string,
  args: string[],
  opts: SpawnOptions & { input?: string; limit?: number; exact?: boolean } = {},
): Promise<string> {
  const { input, limit = 1_000_000, exact = false, ...spawnOpts } = opts;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...spawnOpts, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'] });
    if (input !== undefined) child.stdin?.end(input);
    let out = '';
    let over = false;
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (d: string) => {
      if (out.length < limit) out += d;
      else over = true;
    });
    child.on('error', reject);
    child.on('close', (code, signal) =>
      code === 0 && !(over && exact)
        ? resolve(out.trim())
        : reject(new Error(`${[command, args[0]].filter(Boolean).join(' ')} failed (${over && exact ? 'too long' : (code ?? signal)})`)),
    );
  });
}
