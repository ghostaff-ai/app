// «Cerebro» (agent-memory.md decisions 9–13): the whole record as people browse it in the app,
// read-only, folder by folder. The engine's copy of the record (`record_files`) is what is read;
// its row-level security decides what a person sees, an agent's folders following the agent.

/** A direct entry of a folder of the record: a file, or a subfolder with how many files it holds however deep. */
export interface RecordEntry {
  name: string;
  folder: boolean;
  /** 1 for a file; for a folder, the files under it. */
  files: number;
  /** Bytes: the file's, or the sum of the folder's. */
  size: number;
  /** The latest change under it. */
  updatedAt: string;
  /** False for a file kept without its text (a binary, or over 1 MB), and for a folder holding one. */
  hasText: boolean;
}

/** A file of the record's copy, as listing it gives it: no text. */
export interface RecordRow {
  path: string;
  size: number;
  updatedAt: string;
}

const badSegment = (s: string) => s === '' || s === '.' || s === '..' || s.startsWith('.');

/** A folder of the record as a route names it: '' for its root, else its path ending in '/'; null when it would climb out. */
export function recordFolder(raw: string): string | null {
  const p = raw.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!p) return '';
  return p.split('/').some(badSegment) ? null : `${p}/`;
}

/** A file of the record as a route names it; null when it is empty, climbs out or is too long for the copy. */
export function recordFilePath(raw: string): string | null {
  const p = raw.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p || p.length > 1024 || p.endsWith('/')) return null;
  return p.split('/').some(badSegment) ? null : p;
}

/**
 * The direct entries of `folder` among `rows` (every file under it), folders first, then by name, as
 * the database's `list_record_folder` orders them. `withoutText` holds the paths kept without their text.
 */
export function groupRecordFolder(folder: string, rows: RecordRow[], withoutText: ReadonlySet<string>): RecordEntry[] {
  const byName = new Map<string, RecordEntry>();
  for (const r of rows) {
    if (!r.path.startsWith(folder)) continue;
    const rest = r.path.slice(folder.length);
    const cut = rest.indexOf('/');
    const name = cut === -1 ? rest : rest.slice(0, cut);
    if (!name) continue;
    const key = `${cut === -1 ? 'f' : 'd'}:${name}`;
    const had = byName.get(key);
    const hasText = !withoutText.has(r.path);
    if (!had) {
      byName.set(key, { name, folder: cut !== -1, files: 1, size: r.size, updatedAt: r.updatedAt, hasText });
      continue;
    }
    had.files += 1;
    had.size += r.size;
    if (r.updatedAt > had.updatedAt) had.updatedAt = r.updatedAt;
    had.hasText = had.hasText && hasText;
  }
  return [...byName.values()].sort((a, b) => (a.folder === b.folder ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.folder ? -1 : 1));
}

/** A size as a person reads it («820 B», «12 KB», «3,4 MB»). */
export function recordSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}
