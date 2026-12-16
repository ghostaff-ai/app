// A long job's conversation on our own harness, kept where Claude Code keeps its own (~/.claude/projects), so
// resume.ts saves it at a pause and puts it back for the next execution without knowing whose it is.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Session } from './loop';

const FOLDER = 'ghostaff';
const isUuid = (s: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);

const fileOf = (home: string, id: string) => join(home, '.claude', 'projects', FOLDER, `${id}.jsonl`);

export function saveSession(home: string, session: Session): void {
  const file = fileOf(home, session.id);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(`${file}.next`, `${JSON.stringify(session)}\n`, { mode: 0o600 });
  renameSync(`${file}.next`, file);
}

/** The session, to carry it on with `model`. Throws when it is not there, not ours, or of another model: a conversation is kept in its maker's shape. */
export function loadSession(home: string, id: string, model: string): Session {
  if (!isUuid(id)) throw new Error('not a session');
  const s = JSON.parse(readFileSync(fileOf(home, id), 'utf8')) as Partial<Session>;
  if (s.id !== id || typeof s.prompt !== 'string' || !Array.isArray(s.saved)) throw new Error('not a session of this harness');
  if (s.model !== model) throw new Error(`the session is of ${s.model}, not ${model}`);
  return s as Session;
}
