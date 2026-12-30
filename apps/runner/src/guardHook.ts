// The guard (guard.ts) as the program Claude Code runs before every Bash call: the call on stdin as JSON, exit 2 to
// block it. Apart from guard.ts, which our own harness imports: bundled into it, a program there would run too.

import { readFileSync } from 'node:fs';
import { guardFor, recordDir } from './guard';

function main(): number {
  const call = JSON.parse(readFileSync(0, 'utf8')) as { tool_input?: { command?: string }; cwd?: string };
  const home = process.env.HOME ?? '/home/agente';
  const why = guardFor(home)(call.tool_input?.command ?? '', call.cwd ?? recordDir(home));
  if (!why) return 0;
  process.stderr.write(`Bloqueado por la constitución de los agentes: ${why}\n`);
  return 2;
}

process.exit(main());
