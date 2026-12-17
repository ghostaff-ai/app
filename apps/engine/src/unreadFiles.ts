// What the sync could not read of a runner agent's own files the last time it read them: its photo's blocks
// and proposal, and its trays' and collections' items, each skipped with why, or a whole file that could not
// be read (agent_photos, trays and collections keep both). A chat agent hears it when it saves (photo_write,
// tray_write, collection_write refuse, and their views say it under the file: viewNote); a runner agent writes
// its files with git, so its next run's prompt says it (unreadLines), or it would never know: the app shows
// nothing of a skipped proposal (docs/plans/ongoing/sede-and-trays.md, PR 5).

import { agentPhotoPath, collectionPath, DECISIONS_DIR, trayPath } from '@ghostaff/shared/record';
import type { SkippedBlock } from '@ghostaff/shared';
import type { WidgetsNow } from './widgetCare';

/** One of the agent's files as the sync last left it: what it skipped, and why the whole file could not be read. */
export interface UnreadFile {
  skipped: SkippedBlock[];
  error: string | null;
}

export interface UnreadFiles {
  photo: UnreadFile | null;
  /** Its widgets, for what they need (widgetCare.ts): null when it keeps no photo, `unread` when none of it could be read. */
  widgets: WidgetsNow | 'unread' | null;
  trays: (UnreadFile & { name: string })[];
  collections: (UnreadFile & { name: string })[];
  /** Its open decisions nobody sees, or that break the guide (decision_problems). */
  decisions: { recordId: string; reason: string }[];
}

/** How many problems a prompt names at most; past them, how many more there are. */
export const UNREAD_LINES = 15;

const REASON_CHARS = 300;

const reason = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > REASON_CHARS ? `${one.slice(0, REASON_CHARS - 1)}…` : one;
};

/** How an agent is told where a skipped thing is: «el bloque 3: …», from 1; a photo's proposal is -1, and its
 *  reason already says «la propuesta: …». */
export const skippedLine = (s: SkippedBlock, part: string): string => `${s.index < 0 ? '' : `${part} ${s.index + 1}: `}${reason(s.reason)}`;

/** Said of a file the sync could not read: Ghostaff keeps showing what it last read of it, when there was any. */
const STILL_SHOWN = 'Se sigue viendo lo último que se pudo leer de él, si lo hubo.';

/** The section of a run's prompt that names what wasn't read, or null when every file was read whole. */
export function unreadLines(slug: string, u: UnreadFiles | null): string | null {
  if (!u) return null;
  // First: a decision nobody can read waits for ever.
  const lines = u.decisions.map((d) => `- \`${DECISIONS_DIR}/${d.recordId}.yaml\`: ${reason(d.reason)}`);
  const add = (path: string, f: UnreadFile, part: string) => {
    // A file that can't be read keeps the skipped items of its last good version, whose places no longer match
    // the file: only its error is worth fixing.
    if (f.error) {
      lines.push(`- \`${path}\` no se puede leer: ${reason(f.error)}. ${STILL_SHOWN}`);
      return;
    }
    for (const s of f.skipped) lines.push(`- \`${path}\`: ${skippedLine(s, part)}`);
  };
  if (u.photo) add(agentPhotoPath(slug), u.photo, 'el bloque');
  for (const t of u.trays) add(trayPath(slug, t.name), t, 'el elemento');
  for (const c of u.collections) add(collectionPath(slug, c.name), c, 'el elemento');
  if (!lines.length) return null;
  const shown = lines.slice(0, UNREAD_LINES);
  if (lines.length > shown.length) shown.push(`- y ${lines.length - shown.length} más.`);
  return [
    'La última vez que Ghostaff leyó tus ficheros encontró esto mal, y lo que no pudo leer no lo ve nadie (el número es su lugar en la lista, desde 1). Corrígelo en esta ejecución:',
    ...shown,
  ].join('\n');
}

/**
 * What a chat agent's view of one of its files adds under it: what Ghostaff can't show of it, read now with
 * the sync's own reader, so the agent sees it before it saves (its save would be refused for it). Empty when clean.
 */
export function viewNote(read: () => { skipped: SkippedBlock[] }, part: string): string {
  let skipped: SkippedBlock[];
  try {
    skipped = read().skipped;
  } catch (e) {
    return `\n\nGhostaff no puede leer este fichero: ${reason(e instanceof Error ? e.message : String(e))}. ${STILL_SHOWN}`;
  }
  if (!skipped.length) return '';
  const lines = skipped.slice(0, UNREAD_LINES).map((s) => `- ${skippedLine(s, part)}`);
  if (skipped.length > lines.length) lines.push(`- y ${skipped.length - lines.length} más.`);
  return `\n\nGhostaff no enseña esto de este fichero (el número es su lugar en la lista, desde 1):\n${lines.join('\n')}`;
}
