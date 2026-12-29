// Changing an agent that already works (docs/plans/ongoing/agent-builder.md, slice 4): what an owner reads before
// approving new instructions, and the version that ties a proposal to the text it was written against.

import type { AgentPatch } from './services';
import { fnv1a } from './usage';

export type AgentChange = AgentPatch;

/** Which text these instructions are: a proposal written against another is refused when approved. */
export function instructionsVersion(instructions: string | null): string {
  return instructions === null ? 'none' : `${instructions.length.toString(36)}-${fnv1a(instructions).toString(36)}`;
}

/**
 * What changes between two texts, line by line: «− » what goes, then «+ » what comes, each in its text's order and
 * as many times as it goes or comes. Lines only moved, or only blank ones, are said in words.
 */
export function changedLines(before: string | null, after: string): string {
  const linesOf = (text: string) => text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  const missingFrom = (lines: string[], other: string[]) => {
    const left = new Map<string, number>();
    for (const l of other) left.set(l, (left.get(l) ?? 0) + 1);
    return lines.filter((l) => {
      const n = left.get(l) ?? 0;
      if (n > 0) left.set(l, n - 1);
      return n === 0;
    });
  };
  const old = linesOf(before ?? '');
  const now = linesOf(after);
  const changes = [...missingFrom(old, now).map((l) => `− ${l}`), ...missingFrom(now, old).map((l) => `+ ${l}`)];
  if (changes.length) return changes.join('\n');
  return old.some((l, i) => l !== now[i]) ? 'Las mismas líneas, en otro orden.' : 'Solo cambian los espacios.';
}
