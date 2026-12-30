// The browser an agent's tab lives in. The runner launches Chromium itself, as the unprivileged `agente` user, with
// its DevTools port on loopback: Playwright's MCP server attaches to that port (browser.ts) and so can the person
// taking over the tab from their phone, both at once. A port rather than a pipe, because a pipe has one reader.
// Chromium has no sandbox of its own here: the container is the boundary, for `agente` only, so never as root.

import { spawn } from 'node:child_process';
import { chmodSync, chownSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Debian's Chromium, from the image's apt install; `CHROMIUM_PATH` overrides it (live test, other machines). */
const DEFAULT_CHROMIUM = '/usr/bin/chromium';
const READY_TIMEOUT_MS = 15_000;
const POLL_MS = 50;

export function chromiumArgs(profileDir: string, platform: NodeJS.Platform = process.platform): string[] {
  return [
    '--headless=new',
    '--no-sandbox',
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    // On a Mac (the live tests) Chrome keeps its cookie key in the keychain under HOME. The throwaway HOME has none, so
    // macOS would open a «Keychain Not Found» dialog on the developer's screen.
    ...(platform === 'darwin' ? ['--use-mock-keychain'] : []),
  ];
}

export interface RunningChromium {
  /** `http://127.0.0.1:<port>`: Chromium's DevTools endpoint. */
  cdpUrl: string;
  profileDir: string;
  /** Stops Chromium and deletes its profile. */
  close(): Promise<void>;
}

/**
 * Launches Chromium as `ids` in a fresh profile directory it owns, and resolves once it listens. `onExit` is called
 * if Chromium dies on its own (not on `close`).
 */
export async function launchChromium(ids: { uid: number; gid: number }, onExit: (code: number | null) => void): Promise<RunningChromium> {
  const profileDir = mkdtempSync(join(tmpdir(), 'ghostaff-chromium-'));
  chownSync(profileDir, ids.uid, ids.gid);
  chmodSync(profileDir, 0o700);
  const child = spawn(process.env.CHROMIUM_PATH || DEFAULT_CHROMIUM, chromiumArgs(profileDir), {
    uid: ids.uid,
    gid: ids.gid,
    stdio: 'ignore',
    env: { PATH: process.env.PATH ?? '', HOME: profileDir },
  });
  let closing = false;
  // A failed spawn (ENOENT, EPERM on the uid/gid switch) emits 'error' and never 'exit'.
  const spawnFailed = new Promise<never>((_, reject) => child.once('error', reject));
  spawnFailed.catch(() => {});
  const exited = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)));
  void exited.then((code) => {
    if (!closing) onExit(code);
  });
  const close = async () => {
    closing = true;
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
    rmSync(profileDir, { recursive: true, force: true });
  };

  try {
    const port = await Promise.race([
      readDevToolsPort(profileDir),
      spawnFailed,
      exited.then((code) => {
        throw new Error(`chromium exited (${code}) before it was ready`);
      }),
    ]);
    return { cdpUrl: `http://127.0.0.1:${port}`, profileDir, close };
  } catch (e) {
    await close();
    throw e;
  }
}

/**
 * Chromium writes the port it bound, then its browser's path (`/devtools/browser/<id>`), as the two lines of
 * `<profile>/DevToolsActivePort` once it listens. Read only whole: a file caught mid-write may hold part of the port.
 */
async function readDevToolsPort(profileDir: string): Promise<number> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const [first, second] = readFileSync(join(profileDir, 'DevToolsActivePort'), 'utf8').split('\n');
      const port = Number(first);
      if (Number.isInteger(port) && port > 0 && second?.startsWith('/devtools/browser/')) return port;
    } catch {
      // not written yet
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  throw new Error('chromium did not open its DevTools port in time');
}
