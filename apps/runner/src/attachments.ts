// The files of the conversation that started a run (apps/engine/src/runFiles.ts), left in ~/adjuntos/ before the
// agent starts. Root writes them there, each a new file the agent then owns, so it can read, copy or change them.

import { chownSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const attachmentsDir = (home: string) => join(home, 'adjuntos');

/** A name that stays in the folder: no path, nothing hidden. */
const SAFE_NAME = /^[\w-][\w.-]*$/;

/** Fetches and writes each; the names of those that didn't come. */
export async function saveAttachments(
  files: readonly { path: string; name: string }[],
  agent: { home: string; uid: number; gid: number },
  fetchFile: (path: string) => Promise<Buffer | null>,
): Promise<string[]> {
  if (!files.length) return [];
  const dir = attachmentsDir(agent.home);
  mkdirSync(dir, { recursive: true, mode: 0o755 });
  const missed: string[] = [];
  for (const f of files) {
    const bytes = SAFE_NAME.test(f.name) ? await fetchFile(f.path) : null;
    if (!bytes) {
      missed.push(f.name);
      continue;
    }
    const to = join(dir, f.name);
    // `wx`: never through something already there.
    writeFileSync(to, bytes, { flag: 'wx', mode: 0o644 });
    chownSync(to, agent.uid, agent.gid);
  }
  // Last: while root writes in it, the folder is root's.
  chownSync(dir, agent.uid, agent.gid);
  return missed;
}

/** What the agent is told of the ones that didn't come, after its prompt, so it says so instead of guessing. */
export function missedNote(missed: readonly string[]): string {
  return missed.length ? `\n\nEstos archivos no han llegado a \`~/adjuntos/\` por un fallo de Ghostaff: ${missed.join(', ')}. Si los necesitas, dilo así en tu último mensaje.` : '';
}
