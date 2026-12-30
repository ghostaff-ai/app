import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chromiumArgs, launchChromium } from '../src/chromium';

/** Runs `work` with CHROMIUM_PATH pointing at `path`, as it was after. */
async function withChromium<T>(path: string, work: () => Promise<T>): Promise<T> {
  const before = process.env.CHROMIUM_PATH;
  process.env.CHROMIUM_PATH = path;
  try {
    return await work();
  } finally {
    if (before === undefined) delete process.env.CHROMIUM_PATH;
    else process.env.CHROMIUM_PATH = before;
  }
}

describe('the flags Chromium is launched with', () => {
  const args = chromiumArgs('/tmp/profile-x');

  it('is headless, unsandboxed (the container is the boundary) and fresh', () => {
    expect(args).toEqual(expect.arrayContaining(['--headless=new', '--no-sandbox', '--no-first-run', '--user-data-dir=/tmp/profile-x']));
  });

  it('serves CDP on a free loopback port, never a pipe', () => {
    expect(args).toContain('--remote-debugging-address=127.0.0.1');
    expect(args).toContain('--remote-debugging-port=0');
    expect(args).not.toContain('--remote-debugging-pipe');
  });

  it('asks macOS for no keychain, which its throwaway home does not have, and says nothing of it elsewhere', () => {
    expect(chromiumArgs('/tmp/profile-x', 'darwin')).toContain('--use-mock-keychain');
    expect(chromiumArgs('/tmp/profile-x', 'linux')).not.toContain('--use-mock-keychain');
  });
});

describe('launching Chromium that cannot start', () => {
  it('rejects, with no hang and no uncaught error, when the binary does not exist', async () => {
    const ids = { uid: process.getuid!(), gid: process.getgid!() };
    await withChromium('/nonexistent/chromium', () => expect(launchChromium(ids, () => {})).rejects.toThrow(/ENOENT/));
  }, 5_000);
});

describe('reading the port Chromium bound', () => {
  it('waits for DevToolsActivePort to be whole, its browser path after the port, not a port half written', async () => {
    const box = mkdtempSync(join(tmpdir(), 'fake-chromium-'));
    const fake = join(box, 'chromium');
    // As Chromium might be caught writing it: the port's first digit, then the whole file.
    writeFileSync(
      fake,
      `#!/usr/bin/env bash
for a in "$@"; do case "$a" in --user-data-dir=*) dir="\${a#--user-data-dir=}" ;; esac; done
printf 9 >"$dir/DevToolsActivePort"
sleep 0.3
printf '9222\n/devtools/browser/0b6a' >"$dir/DevToolsActivePort"
exec sleep 30
`,
    );
    chmodSync(fake, 0o755);
    try {
      const chromium = await withChromium(fake, () => launchChromium({ uid: process.getuid!(), gid: process.getgid!() }, () => {}));
      await chromium.close();
      expect(chromium.cdpUrl).toBe('http://127.0.0.1:9222');
    } finally {
      rmSync(box, { recursive: true, force: true });
    }
  }, 5_000);
});
