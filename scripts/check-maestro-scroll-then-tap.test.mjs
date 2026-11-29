// Tests scripts/check-maestro-scroll-then-tap.js (run by `pnpm scripts:test`).
//
// Guards the settle between a `scrollUntilVisible` and the `tapOn` of the same
// element. Without it the tap lands on a list that is still gliding, Android
// spends it stopping the fling, and the flow dies one step later on a wait for a
// screen that never opened (Órdago, two release-PR flows, 2026-09-30).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, 'check-maestro-scroll-then-tap.js');
const REPO_FLOWS = path.resolve(HERE, '../.maestro/flows');

function run(dir) {
  try {
    const out = execFileSync('node', [SCRIPT, `--dir=${dir}`], { encoding: 'utf8', stdio: 'pipe' });
    return { code: 0, out };
  } catch (err) {
    return { code: err.status, out: `${err.stdout || ''}${err.stderr || ''}` };
  }
}

function checkFlow(commands) {
  const dir = mkdtempSync(path.join(tmpdir(), 'maestro-scroll-tap-'));
  try {
    mkdirSync(path.join(dir, 'ci'));
    writeFileSync(path.join(dir, 'ci', 'flow.yaml'), `appId: \${APP_ID}\n---\n${commands}`);
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const scroll = (id, extra = '') => `- scrollUntilVisible:
    element:
      id: "${id}"
    direction: DOWN
${extra}    timeout: 20000
`;
const tap = (id) => `- tapOn:
    id: "${id}"
`;
const settle = `- waitForAnimationToEnd:
    timeout: 5000
`;

test('a scroll straight into a tap on the same element is reported', () => {
  const { code, out } = checkFlow(scroll('card-a') + tap('card-a'));
  assert.equal(code, 1);
  assert.match(out, /ci\/flow\.yaml/);
  assert.match(out, /card-a/);
});

test('centerElement alone does not pass: the list is still moving when it stops', () => {
  const { code } = checkFlow(scroll('card-a', '    centerElement: true\n') + tap('card-a'));
  assert.equal(code, 1);
});

test('centred and settled passes', () => {
  const { code } = checkFlow(scroll('card-a', '    centerElement: true\n') + settle + tap('card-a'));
  assert.equal(code, 0);
});

test('settled without centring passes — the settle is the half this check demands', () => {
  const { code } = checkFlow(scroll('card-a') + settle + tap('card-a'));
  assert.equal(code, 0);
});

test('a tap on a different element than the one scrolled to is out of scope', () => {
  const { code } = checkFlow(scroll('state-default') + tap('propose-button'));
  assert.equal(code, 0);
});

test('a text selector on both sides is matched too', () => {
  const { code, out } = checkFlow(`- scrollUntilVisible:
    element: "Ver todo"
    direction: DOWN
- tapOn: "Ver todo"
`);
  assert.equal(code, 1);
  assert.match(out, /Ver todo/);
});

test('the race is found inside a nested runFlow commands block', () => {
  const { code } = checkFlow(`- runFlow:
    when:
      visible:
        id: "hub-list"
    commands:
${(scroll('card-a') + tap('card-a')).replace(/^/gm, '      ')}`);
  assert.equal(code, 1);
});

test('comments between the scroll and the tap do not hide the race', () => {
  const { code } = checkFlow(`${scroll('card-a')}# Tap the checkbox itself, not the row.\n${tap('card-a')}`);
  assert.equal(code, 1);
});

test('a flow without a scroll passes', () => {
  const { code } = checkFlow(tap('card-a'));
  assert.equal(code, 0);
});

test("the repo's own flows pass", () => {
  const { code, out } = run(REPO_FLOWS);
  assert.equal(code, 0, out);
});
