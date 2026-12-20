import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { launchChromium } from '../src/chromium';

// Needs a real Chromium: skipped unless CHROMIUM_PATH points at one.
describe.skipIf(!process.env.CHROMIUM_PATH)('launching Chromium for real', () => {
  it('serves CDP on loopback and removes its profile on close', async () => {
    const ids = { uid: process.getuid!(), gid: process.getgid!() };
    const exits: Array<number | null> = [];
    const chromium = await launchChromium(ids, (code) => exits.push(code));
    try {
      expect(new URL(chromium.cdpUrl).hostname).toBe('127.0.0.1');
      const version = (await (await fetch(`${chromium.cdpUrl}/json/version`)).json()) as { Browser: string };
      expect(version.Browser).toMatch(/Chrom/);
      expect(existsSync(chromium.profileDir)).toBe(true);
    } finally {
      await chromium.close();
    }
    expect(existsSync(chromium.profileDir)).toBe(false);
  }, 30_000);
});
