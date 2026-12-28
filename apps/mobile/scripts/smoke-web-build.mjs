// Opens a finished web build in a headless browser and checks that the sign-in screen shows without an error, so a
// build that doesn't start never reaches ghostaff.ai. It serves the folder itself and lets the browser reach nothing
// else: no Supabase, no Google, nobody signed in, nothing written.
//
//   node scripts/smoke-web-build.mjs <the build's folder>
//
// Needs Chrome or Chromium and no package: GitHub's ubuntu runners have google-chrome. $CHROME names another one.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const WAIT_MS = 30_000;
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf' };
// The code by email, on components/auth/SignIn.tsx: the field is on no other screen of someone who isn't signed in.
const SIGN_IN_SHOWS = `!!document.querySelector('input[placeholder="tu@correo.com"]')?.getClientRects().length`;

const out = process.argv[2];
const problems = [];
let browser;
let server;
let profile;
async function end(why) {
  if (browser && browser.exitCode === null && browser.signalCode === null) {
    const gone = new Promise((resolve) => browser.once('exit', resolve));
    process.kill(-browser.pid, 'SIGKILL');
    await gone;
  }
  server?.close();
  // The browser's helpers write there until they are gone, a moment after it.
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  if (why) console.error(`smoke-web-build: ${[why, ...problems].join('\n  ')}`);
  process.exit(why ? 1 : 0);
}

if (!out || !existsSync(join(out, 'index.html'))) await end(`no web build at «${out ?? ''}» (usage: smoke-web-build.mjs <the build's folder>)`);
const base = /<script src="([^"]*)\/_expo\//.exec(readFileSync(join(out, 'index.html'), 'utf8'))?.[1];
if (base === undefined) await end('index.html loads no scripts');

const asked = new Map();
server = createServer((request, response) => {
  const url = decodeURIComponent(new URL(request.url, 'http://build').pathname);
  const file = join(out, normalize(url.startsWith(`${base}/`) ? url.slice(base.length) : url));
  const isFile = existsSync(file) && statSync(file).isFile();
  const isTheApps = /\/(_expo|assets)\//.test(url);
  if (!isFile && isTheApps) {
    problems.push(`${url} is not in the build`);
    return response.writeHead(404).end();
  }
  // Only what the app's code asks for: the browser asks for the tab's icon on its own, again each time the page sets it.
  if (isFile && isTheApps) asked.set(url, (asked.get(url) ?? 0) + 1);
  const served = isFile ? file : join(out, 'index.html');
  // Nothing is kept, or the browser's cache would hide a file that is downloaded twice.
  response.writeHead(200, { 'content-type': TYPES[extname(served)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(served));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

const chrome = [process.env.CHROME, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find((name) => name && spawnSync(name, ['--version']).status === 0);
if (!chrome) await end('no Chrome or Chromium here: install one, or name it in $CHROME');
profile = mkdtempSync(join(tmpdir(), 'smoke-web-'));
browser = spawn(
  chrome,
  // Only our own build runs in it, so it goes without the sandbox some runners don't allow.
  ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--remote-debugging-pipe', 'about:blank'],
  // A process group of its own, so that its helpers end with it.
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], detached: true },
);
browser.on('error', (e) => void end(`the browser did not start (${e.message})`));
browser.stdio[3].on('error', () => {});

const waiting = new Map();
let calls = 0;
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    waiting.set(++calls, { resolve, reject });
    browser.stdio[3].write(`${JSON.stringify({ id: calls, method, params, sessionId })}\0`);
  });
let read = '';
browser.stdio[4].setEncoding('utf8').on('data', (chunk) => {
  const messages = (read + chunk).split('\0');
  read = messages.pop();
  for (const { id, result, error, method, params } of messages.map((m) => JSON.parse(m))) {
    if (id) {
      const call = waiting.get(id);
      waiting.delete(id);
      if (error) call.reject(new Error(error.message));
      else call.resolve(result);
    } else if (method === 'Runtime.exceptionThrown') {
      problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    } else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      problems.push(params.args.map((a) => a.value ?? a.description).join(' '));
    }
  }
});

const late = setTimeout(() => void end(`the sign-in screen did not show in ${WAIT_MS / 1000} s`), WAIT_MS);
try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  const { errorText } = await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${base}/` }, sessionId);
  if (errorText) await end(`the build did not open (${errorText})`);
  let shown = false;
  while (!shown && !problems.length) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    shown = (await send('Runtime.evaluate', { expression: SIGN_IN_SHOWS }, sessionId)).result.value === true;
  }
  // What goes wrong just after it shows counts too.
  if (shown) await new Promise((resolve) => setTimeout(resolve, 1000));
} catch (e) {
  await end(`the browser stopped answering (${e.message})`);
}
clearTimeout(late);
// A preload the app doesn't recognise as the file it asks for is downloaded again.
for (const [url, times] of asked) if (times > 1) problems.push(`${url} was downloaded ${times} times`);
if (problems.length) await end('the build has errors');
console.log(`The sign-in screen shows, with ${[...asked.keys()].filter((u) => u.endsWith('.js')).length} scripts and no errors`);
await end();
