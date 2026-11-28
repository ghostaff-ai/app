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

/** Like `run`, and resolves with what the command printed, trimmed. */
export function output(command: string, args: string[], opts: SpawnOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...opts, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (d: string) => {
      if (out.length < 1_000_000) out += d;
    });
    child.on('error', reject);
    child.on('close', (code, signal) =>
      code === 0 ? resolve(out.trim()) : reject(new Error(`${[command, args[0]].filter(Boolean).join(' ')} failed (${code ?? signal})`)),
    );
  });
}
