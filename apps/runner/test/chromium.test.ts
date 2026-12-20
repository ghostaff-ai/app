import { describe, expect, it } from 'vitest';
import { chromiumArgs, launchChromium } from '../src/chromium';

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
});

describe('launching Chromium that cannot start', () => {
  it('rejects, with no hang and no uncaught error, when the binary does not exist', async () => {
    const before = process.env.CHROMIUM_PATH;
    process.env.CHROMIUM_PATH = '/nonexistent/chromium';
    try {
      const ids = { uid: process.getuid!(), gid: process.getgid!() };
      await expect(launchChromium(ids, () => {})).rejects.toThrow(/ENOENT/);
    } finally {
      if (before === undefined) delete process.env.CHROMIUM_PATH;
      else process.env.CHROMIUM_PATH = before;
    }
  }, 5_000);
});
