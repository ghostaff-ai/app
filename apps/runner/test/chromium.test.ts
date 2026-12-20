import { describe, expect, it } from 'vitest';
import { chromiumArgs } from '../src/chromium';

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
