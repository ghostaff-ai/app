#!/usr/bin/env node
// Rejects a `${{ }}` expression a dispatcher or an event can set, spliced into a workflow's
// `run:` script. GitHub substitutes the expression before the shell parses the line, so a value
// carrying shell metacharacters runs as script. Bind it in the step's `env:` and read "$VAR".
// Ported from Órdago (ordago-apps scripts/check-workflow-input-injection.js), without its
// baseline: every site here is fixed. A `choice` input is flagged too: the rule checks where a
// value is read, not its declared type, which keeps it mechanical.
//
//   node scripts/check-workflow-injection.mjs   # exit 1 and a list when a workflow does it

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// `secrets.*`, `matrix.*` and `steps.*` are the workflow's own; these come from outside it.
const UNTRUSTED = /\$\{\{[^}]*?\b(?:inputs\.|github\.event\.|github\.head_ref\b)[^}]*\}\}/g;

/**
 * The untrusted expressions inside `run:` scripts of one workflow's text, with their line
 * numbers. Reads YAML by indentation: a `run: |` or `run: >` block is every following line
 * indented deeper than the `run:` key, as YAML's block scalars are.
 */
export function scan(text) {
  const hits = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:-\s+)?run:\s?(.*)$/.exec(lines[i]);
    if (!m) continue;
    const keyIndent = lines[i].indexOf('run:');
    const inline = m[2];
    const body = [[i, inline]];
    if (/^[|>][-+0-9]*\s*(#.*)?$/.test(inline.trim())) {
      body.length = 0;
      for (let j = i + 1; j < lines.length; j++) {
        const line = lines[j];
        if (line.trim() !== '' && line.search(/\S/) <= keyIndent) break;
        body.push([j, line]);
      }
    }
    for (const [n, line] of body) {
      for (const hit of line.match(UNTRUSTED) ?? []) hits.push({ line: n + 1, hit });
    }
  }
  return hits;
}

export function scanDir(dir) {
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .flatMap((file) => scan(readFileSync(join(dir, file), 'utf8')).map((h) => ({ file, ...h })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');
  const hits = scanDir(dir);
  if (hits.length) {
    console.error('An expression from outside the workflow is spliced into a `run:` script:\n');
    for (const { file, line, hit } of hits) console.error(`  .github/workflows/${file}:${line}  ${hit}`);
    console.error('\nBind it in the step\'s `env:` and read it as "$VAR" instead.');
    process.exit(1);
  }
  console.log('check-workflow-injection: workflows OK');
}
