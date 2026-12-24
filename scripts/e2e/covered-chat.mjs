#!/usr/bin/env node
// A chat covered by another screen keeps only the rows it showed. On the web a covered screen is `display: none`, and
// @legendapp/list before 3.10.0 then measured its rows as nothing high, took them all to fit and drew every loaded
// message, for as long as the page stayed open. The jest suites replace the list, so only a real browser shows it.
//
//   pnpm e2e:covered-chat          builds the web app against the local Supabase (pnpm db:start) and checks it
//   WEB_DIST=<folder> …            checks that build instead (made with WEB_BASE_URL=/app and the local Supabase)
//   CHROMIUM=<path> …              the browser, when it isn't found by itself
//
// Run by hand after touching the chat's list or its library; CI doesn't. It signs in to the busy company of
// `seed.sh smooth`, whose Dirección has 700 messages.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localUrl } from './smooth-company.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const EMAIL = 'e2e-smooth@ghostaff.test';
/** A desktop window holds about ten messages and the list keeps some either side, of the hundreds loaded. */
const MOST_ROWS = 80;
const TIMEOUT = 30_000;

const status = execFileSync('npx', ['supabase', 'status', '-o', 'env'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const local = Object.fromEntries([...status.matchAll(/^(\w+)="(.*)"$/gm)].map(([, name, value]) => [name, value]));
const supabase = localUrl(local.API_URL);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const work = mkdtempSync(join(tmpdir(), 'covered-chat-'));
const cleanUp = [() => rmSync(work, { recursive: true, force: true, maxRetries: 5 })];

function build() {
  const out = join(work, 'dist');
  execFileSync('npx', ['expo', 'export', '--platform', 'web', '--clear', '--output-dir', out], {
    cwd: join(ROOT, 'apps/mobile'),
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, CI: '1', APP_ENV: 'dev', WEB_BASE_URL: '/app', SUPABASE_URL_DEV: supabase, SUPABASE_ANON_KEY_DEV: local.ANON_KEY },
  });
  return out;
}

/** The build at /app, as ghostaff.ai serves it: any address that isn't a file is the app's page. */
async function serve(dist) {
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.webp': 'image/webp', '.ttf': 'font/ttf' };
  const server = createServer((req, res) => {
    const asked = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/app/, ''));
    const file = asked.startsWith(dist) && existsSync(asked) && statSync(asked).isFile() ? asked : join(dist, 'index.html');
    res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  cleanUp.push(() => server.close());
  return `http://127.0.0.1:${server.address().port}/app/`;
}

/** The person's session, by a sign-in link the local Auth makes without sending it. */
async function signIn() {
  const post = async (path, key, body) => {
    const res = await fetch(`${supabase}/auth/v1/${path}`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.json();
  };
  const link = await post('admin/generate_link', local.SERVICE_ROLE_KEY, { type: 'magiclink', email: EMAIL });
  return post('verify', local.ANON_KEY, { type: 'magiclink', token_hash: link.hashed_token });
}

/** A page in a browser of its own, driven over its debugging port. */
async function openPage() {
  const found = [process.env.CHROMIUM, '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((path) => path && existsSync(path));
  if (!found) throw new Error('No Chromium or Chrome here: say where it is with CHROMIUM=<path>');
  const profile = join(work, 'profile');
  const browser = spawn(found, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  const closed = new Promise((done) => browser.once('exit', done));
  // Asked to close, not killed: its other processes would go on writing in the folder about to be deleted.
  let close = () => browser.kill();
  cleanUp.unshift(async () => {
    close();
    await closed;
  });
  const portFile = join(profile, 'DevToolsActivePort');
  await until('the browser to start', () => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'));
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, failed) => {
    socket.onopen = done;
    socket.onerror = () => failed(new Error('The browser took no connection'));
  });
  const waiting = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result);
    waiting.delete(id);
  };
  const send = (method, params = {}) =>
    new Promise((done) => {
      waiting.set(++last, done);
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  close = () => void send('Browser.close');
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { send, evaluate };
}

async function until(what, check) {
  const end = Date.now() + TIMEOUT;
  for (;;) {
    const got = await check();
    if (got) return got;
    if (Date.now() > end) throw new Error(`Waited ${TIMEOUT / 1000} s for ${what}`);
    await sleep(100);
  }
}

async function main() {
  execFileSync('bash', ['scripts/e2e/seed.sh', 'smooth'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, SUPABASE_URL: supabase, SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY } });
  const url = await serve(process.env.WEB_DIST ?? build());
  const session = await signIn();
  const page = await openPage();
  // supabase-js's own name for where a page keeps the session (apps/mobile/lib/auth/sessionStorage.ts).
  const storageKey = `sb-${new URL(supabase).hostname.split('.')[0]}-auth-token`;
  await page.send('Page.enable');
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem(${JSON.stringify(storageKey)}, ${JSON.stringify(JSON.stringify(session))})` });
  await page.send('Page.navigate', { url });

  const agents = `[...document.querySelectorAll('[data-testid^="sidebar-equipo-"]')]`;
  const bubbles = `[...document.querySelectorAll('[data-testid="bubble"]')]`;
  const shown = `${bubbles}.filter((b) => b.checkVisibility()).length`;
  await until('the team in the sidebar', () => page.evaluate(`${agents}.length > 1`));
  await page.evaluate(`${agents}[0].click()`);
  await until("Dirección's messages", () => page.evaluate(`${shown} > 0`));
  await sleep(2000);
  const open = await page.evaluate(`${bubbles}.length`);

  await page.evaluate(`${agents}[1].click()`);
  await until("the second agent's messages", () => page.evaluate(`${shown} > 0 && ${bubbles}.some((b) => !b.checkVisibility())`));
  // The list measures its rows again a moment after it is hidden.
  await sleep(3000);
  const covered = await page.evaluate(`${bubbles}.filter((b) => !b.checkVisibility()).length`);

  console.log(`Dirección's chat draws ${open} messages while open and ${covered} once covered`);
  if (open === 0 || open > MOST_ROWS) throw new Error(`An open chat should draw between 1 and ${MOST_ROWS} messages, not ${open}`);
  if (covered === 0 || covered > MOST_ROWS) throw new Error(`A covered chat should keep between 1 and ${MOST_ROWS} messages, not ${covered}`);
}

try {
  await main();
} finally {
  for (const step of cleanUp) await step();
}
