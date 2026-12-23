// Closing an organisation removes its secrets (docs/plans/ideas/leave-and-export.md), and finds them by what they
// all share: a name that starts `org-<id>-` and the label `org_id`. A secret stored any other way would stay in the
// vault for good, so a new kind of secret fails here until it has both, or is listed as the platform's own.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as vault from '../src/vault';

const SRC = join(__dirname, '../src');
const ORG = '10000000-0000-4000-8000-000000000001';

/** Every `vault.put(...)` call in the engine: its file and its arguments, parentheses balanced. */
function puts(): { file: string; args: string }[] {
  const out: { file: string; args: string }[] = [];
  for (const f of readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts'))) {
    const text = readFileSync(join(SRC, f), 'utf8');
    for (const m of text.matchAll(/\bvault\.put\(/g)) {
      const from = m.index + m[0].length;
      let depth = 1;
      let to = from;
      while (depth > 0 && to < text.length) {
        if (text[to] === '(') depth++;
        else if (text[to] === ')') depth--;
        to++;
      }
      out.push({ file: f, args: text.slice(from, to - 1) });
    }
  }
  return out;
}

describe('every secret of an organisation can be found by its organisation', () => {
  const names = Object.entries(vault).filter(([k, v]) => k.endsWith('SecretName') && typeof v === 'function') as [string, (org: string, x: string) => string][];

  it('is named after it', () => {
    expect(names.length).toBeGreaterThanOrEqual(9);
    for (const [k, name] of names) expect(name(ORG, 'algo@example.com'), k).toMatch(new RegExp(`^org-${ORG}-.`));
  });

  it('carries its id as a label', () => {
    const all = puts();
    expect(all.length).toBeGreaterThanOrEqual(13);
    // Ghostaff's own registration with a maker's MCP server: one for every organisation, nobody's data.
    const platform = all.filter((p) => p.args.includes("kind: 'mcp-client'"));
    expect(platform.map((p) => p.file)).toEqual(['mcp.ts']);
    expect(all.filter((p) => !platform.includes(p) && !/\borg_id:/.test(p.args)).map((p) => p.file)).toEqual([]);
  });
});
