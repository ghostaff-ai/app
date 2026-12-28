import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// scripts/smoke-web-build.mjs on a small made-up build: a page that shows the sign-in field. It drives a real browser,
// as the Web workflow does; CI's runners have one, and a machine without one skips this outside CI.

const root = resolve(__dirname, '..');
const JS = '_expo/static/js/web';
const browser = [process.env.CHROME, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find(
  (name) => name && spawnSync(name, ['--version']).status === 0,
);

const builds: string[] = [];
afterAll(() => builds.forEach((b) => rmSync(b, { recursive: true })));

/** A build whose one script shows the sign-in field and then runs `then`. */
function build(then: string) {
  const out = mkdtempSync(join(tmpdir(), 'smoke-web-'));
  builds.push(out);
  const files = {
    'index.html': `<html><head><title>Ghostaff</title><link rel="icon" href="/app/favicon.ico"></head><body><div id="root"></div><script src="/app/${JS}/entry.js" defer></script></body></html>`,
    'favicon.ico': 'icon',
    [`${JS}/entry.js`]: `document.getElementById('root').innerHTML = '<input placeholder="tu@correo.com">';\n${then}`,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), text);
  }
  return out;
}
const run = (out: string) =>
  spawnSync('node', [join(root, 'scripts/smoke-web-build.mjs'), out], { encoding: 'utf8', env: { ...process.env, CHROME: browser } });

(browser || process.env.CI ? describe : describe.skip)('scripts/smoke-web-build.mjs, in a browser', () => {
  jest.setTimeout(60_000);

  it('passes when the page sets its tab icon again: the browser downloads the icon on its own', () => {
    const { status, stdout, stderr } = run(build(`const icon = document.createElement('link'); icon.rel = 'icon'; icon.href = '/app/favicon.ico?again'; document.head.append(icon);`));
    expect(stderr).not.toContain('smoke-web-build');
    expect(stdout).toContain('The sign-in screen shows, with 1 scripts and no errors');
    expect(status).toBe(0);
  });

  it('fails when the app downloads one of its files twice', () => {
    const { status, stderr } = run(build(`fetch('/app/${JS}/entry.js');`));
    expect(stderr).toContain(`/app/${JS}/entry.js was downloaded 2 times`);
    expect(status).toBe(1);
  });
});
