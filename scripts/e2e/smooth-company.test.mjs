// Run with: node --test scripts/e2e/smooth-company.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { buildCompany, buildDecisions, idFor, localUrl, MESSAGES, photoPng } from './smooth-company.mjs';

const org = idFor('test', 'org');
const main = idFor('test', 'main');
const build = (more = {}) => buildCompany({ orgId: org, mainId: main, person: { id: idFor('test', 'eva'), name: 'Eva' }, now: 1_800_000_000_000, ...more });

test('a second run makes the same rows, so it adds nothing', () => {
  const [first, second] = [build(), build()];
  assert.deepEqual(first, second);
  for (const rows of [first.agents, first.threads, first.messages]) assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
});

test("Dirección's chat is the long one, oldest first, and keeps a chat already opened", () => {
  const opened = idFor('test', 'opened');
  const { threads, messages } = build({ mainThread: opened });
  const chat = messages.filter((m) => m.thread_id === opened);
  assert.equal(chat.length, MESSAGES);
  assert.equal(threads.find((t) => t.agent_id === main).id, opened);
  assert.deepEqual(chat.map((m) => m.created_at), chat.map((m) => m.created_at).toSorted());
});

test('every photo is stored under its own message, where the app may open it', () => {
  const { messages, photos } = build();
  const shown = messages.flatMap((m) => m.parts.filter((p) => p.type === 'document').map((p) => [p.path, `${org}/${m.thread_id}/${m.id}/foto.png`]));
  assert.ok(shown.length >= 70);
  for (const [path, expected] of shown) assert.equal(path, expected);
  assert.deepEqual(photos.map((p) => p.path), shown.map(([path]) => path));
});

test("no other agent has Dirección's ghost, which the flow taps", () => {
  assert.ok(build().agents.every((a) => a.ghost !== 'secretaria'));
});

test('two photos are two different, valid images', () => {
  const size = { width: 16, height: 8 };
  const [a, b] = [photoPng(1, size), photoPng(2, size)];
  assert.notDeepEqual(a, b);
  const at = a.indexOf('IDAT');
  assert.equal(inflateSync(a.subarray(at + 4, at + 4 + a.readUInt32BE(at - 4))).length, (16 * 3 + 1) * 8);
});

test('the decisions have a file each', () => {
  const files = buildDecisions();
  assert.equal(new Set(files.map(([name]) => name)).size, files.length);
});

test('it writes to the local Supabase only', () => {
  assert.equal(localUrl(), 'http://127.0.0.1:54321');
  assert.throws(() => localUrl('https://abc.supabase.co'), /Only the local/);
  assert.throws(() => execFileSync('node', [new URL('./smooth-company.mjs', import.meta.url).pathname, 'chat'], { env: { ...process.env, SUPABASE_URL: 'https://abc.supabase.co', SERVICE_ROLE_KEY: 'x' }, stdio: 'pipe' }), /Only the local/);
});
