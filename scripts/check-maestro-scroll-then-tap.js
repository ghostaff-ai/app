#!/usr/bin/env node
// Maestro guardrail: never tap an element in the same breath that scrolled it
// into view. Ported from Órdago (ordago-apps/scripts/check-maestro-scroll-then-tap.js).
//
//   node scripts/check-maestro-scroll-then-tap.js [--dir=.maestro/flows]
//
// `scrollUntilVisible` returns the moment its target peeks over the edge, by
// default at the very bottom of the screen, under the gesture bar, and the list
// is still gliding from the last swipe when it does. A `tapOn` sent right then
// lands on a moving list: Android spends the touch stopping the fling and does
// nothing else. The flow then dies one step LATER, on whatever wait expected the
// result, which reads like an app bug rather than a timing one. Órdago lost two
// release-PR flows that way on 2026-09-30.
//
// The fix is to centre the target and let the list settle before touching it:
//
//   - scrollUntilVisible: { element: { id: X }, centerElement: true }
//   - waitForAnimationToEnd: { timeout: 5000 }
//   - tapOn: { id: X }
//
// This check flags the one shape that is always the race: `scrollUntilVisible`
// of X IMMEDIATELY followed by `tapOn` X. The settle is what makes the tap safe,
// so `centerElement` alone does not pass (the list is still moving when a
// centring scroll stops too). The settle alone does pass: centring is
// recommended, but the settle is what closes the race.
//
// Out of scope, deliberately: a scroll that reveals one thing followed by a tap
// on another (nothing says the tapped element just arrived), and a subflow that
// scrolls with the caller tapping afterwards (the pair spans two files).

const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

function arg(flag, def) {
  const a = process.argv.find((x) => x.startsWith(`${flag}=`));
  return a ? a.slice(flag.length + 1) : def;
}

function listFlowFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFlowFiles(full));
    else if (/\.ya?ml$/.test(entry.name)) out.push(full);
  }
  return out.sort();
}

/** `{ id, text }` of a Maestro selector, or null when it names neither. */
function selectorKey(selector) {
  if (typeof selector === 'string') return { id: undefined, text: selector };
  if (!selector || typeof selector !== 'object') return null;
  const { id, text } = selector;
  if (id === undefined && text === undefined) return null;
  return { id, text };
}

function sameTarget(a, b) {
  if (!a || !b) return false;
  if (a.id !== undefined || b.id !== undefined) return a.id === b.id;
  return a.text === b.text;
}

function commandName(cmd) {
  if (typeof cmd === 'string') return cmd;
  if (cmd && typeof cmd === 'object') return Object.keys(cmd)[0];
  return undefined;
}

/** Every command list in a flow: the top level plus each nested `commands:`. */
function* commandLists(commands) {
  if (!Array.isArray(commands)) return;
  yield commands;
  for (const cmd of commands) {
    if (!cmd || typeof cmd !== 'object') continue;
    for (const body of Object.values(cmd)) {
      if (body && typeof body === 'object' && Array.isArray(body.commands)) {
        yield* commandLists(body.commands);
      }
    }
  }
}

/** Violations in one flow's source, as `{ target }` entries. */
function findViolations(source) {
  const docs = YAML.parseAllDocuments(source).map((d) => d.toJS());
  const lists = [];
  for (const doc of docs) {
    if (Array.isArray(doc)) lists.push(...commandLists(doc));
    else if (doc && typeof doc === 'object') {
      for (const hook of ['onFlowStart', 'onFlowComplete']) lists.push(...commandLists(doc[hook]));
    }
  }

  const violations = [];
  for (const list of lists) {
    for (let i = 0; i + 1 < list.length; i++) {
      if (commandName(list[i]) !== 'scrollUntilVisible') continue;
      if (commandName(list[i + 1]) !== 'tapOn') continue;
      const scrolled = selectorKey(list[i].scrollUntilVisible?.element);
      const tapped = selectorKey(list[i + 1].tapOn);
      if (!sameTarget(scrolled, tapped)) continue;
      violations.push({ target: scrolled.id ?? scrolled.text });
    }
  }
  return violations;
}

function collectProblems(dir) {
  const files = listFlowFiles(dir);
  const problems = [];
  for (const file of files) {
    for (const v of findViolations(fs.readFileSync(file, 'utf8'))) {
      problems.push(`${file}: scrollUntilVisible "${v.target}" is followed straight by tapOn "${v.target}"`);
    }
  }
  return { files, problems };
}

function main() {
  const dir = arg('--dir', path.join(__dirname, '..', '.maestro', 'flows'));
  if (!fs.existsSync(dir)) {
    console.error(`check-maestro-scroll-then-tap: no such directory: ${dir}`);
    process.exit(1);
  }
  const { files, problems } = collectProblems(dir);
  if (problems.length > 0) {
    console.error('Maestro scroll-then-tap guardrail failed:\n');
    for (const p of problems) console.error(`  ✗ ${p}`);
    console.error(
      '\nThe list is still moving when scrollUntilVisible returns, so the tap only stops it.' +
        '\nAdd `centerElement: true` to the scroll and `waitForAnimationToEnd: {timeout: 5000}` before the tap.' +
        '\nSee the header of scripts/check-maestro-scroll-then-tap.js.',
    );
    process.exit(1);
  }
  console.log(`check-maestro-scroll-then-tap: ${files.length} flow files OK`);
}

if (require.main === module) main();

module.exports = { findViolations, collectProblems };
