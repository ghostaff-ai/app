// The engine's one copy of an organisation's record (docs/plans/ongoing/every-agent-answers-in-chat.md,
// «The record's copy», decisions 5 and 7): every file at the record's head in `record_files`
// (supabase/migrations/20261201800000_record_files.sql), its text when it is text of 1 MB at most.
// A chat turn reads the record from it without a clone; the memory (memory.ts) is its rows under
// `memoria/`.
//
// The record is the master. `syncOrg` (recordSync.ts) projects it here incrementally, on whichever
// host keeps it: one tree call at the head, only the blobs whose sha changed fetched, the paths gone
// from the record removed, and the head kept so a sync that finds the same head reads nothing more.

import type { RecordRepo } from './recordSync';

/** The most bytes of a file's text the copy keeps (decision 5); a bigger file is listed with its size. */
export const MAX_RECORD_TEXT_BYTES = 1024 * 1024;

/** The longest path the copy keeps (`record_files.path`'s check); a longer one is left out and named. */
export const MAX_RECORD_PATH = 1024;

/** How many files a sync reads at once from one organisation's record: GitHub limits calls in flight. */
export const FETCH_AT_ONCE = 8;

/**
 * `fn` over `items`, `atOnce` at a time at most, the results in the items' order. After a failure nothing new
 * starts, and it throws the earliest failed item's error once what was in flight has ended: whoever catches it
 * and goes on reading never adds to calls still open.
 */
export async function mapAtOnce<T, R>(items: readonly T[], atOnce: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const failures: { at: number; error: unknown }[] = [];
  const worker = async () => {
    while (!failures.length && next < items.length) {
      const at = next++;
      try {
        out[at] = await fn(items[at]!);
      } catch (error) {
        failures.push({ at, error });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  const [first] = failures.sort((a, b) => a.at - b.at);
  if (first) throw first.error;
  return out;
}

/** How much a sync hands the store in one write: rows and bytes of text. */
const SAVE_ROWS = 100;
const SAVE_BYTES = 4 * 1024 * 1024;

/** A file of the record as the copy keeps it. */
export interface RecordFile {
  path: string;
  /** Its text; null for a binary or a file over `MAX_RECORD_TEXT_BYTES`. */
  content: string | null;
  /** Its blob in the record. */
  sha: string;
  /** The blob's size in bytes. */
  size: number;
  /** Who changed it last, as a memory write's commit signs it; null when it came from the record another way. */
  updatedBy: string | null;
}

/** The copy, with the service role. */
export interface RecordFilesStore {
  /** The commit the copy was last synced at; null before the first sync. */
  syncedHead(orgId: string): Promise<string | null>;
  setSyncedHead(orgId: string, sha: string): Promise<void>;
  /** Every file of the copy: its path and blob. */
  recordIndex(orgId: string): Promise<Map<string, string>>;
  /** New and changed files, by path. */
  saveRecordFiles(orgId: string, files: RecordFile[]): Promise<void>;
  removeRecordFiles(orgId: string, paths: string[]): Promise<void>;
}

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * A blob's text, or null when it is not text: a NUL in its first 8 KB (git's own test), or not valid
 * UTF-8. A NUL further on makes it binary too, since Postgres' text cannot hold one.
 */
export function textOf(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return UTF8.decode(bytes);
  } catch {
    return null;
  }
}

/**
 * The record at `head` into the copy, the record winning: new and changed blobs fetched and saved,
 * paths gone from the record removed, then `head` kept. Nothing read past the head's check when the
 * copy is already at `head`. Returns what changed, for the tick's summary.
 */
export async function projectRecord(store: RecordFilesStore, repo: RecordRepo, orgId: string, head: string): Promise<string[]> {
  if ((await store.syncedHead(orgId)) === head) return [];
  const notes: string[] = [];
  const listed = await repo.wholeTree(head);
  const tooLong = listed.filter((f) => f.path.length > MAX_RECORD_PATH);
  for (const f of tooLong) notes.push(`record: ${f.path.slice(0, 80)}… has a path over ${MAX_RECORD_PATH} characters, not copied`);
  const inRecord = listed.filter((f) => f.path.length <= MAX_RECORD_PATH);
  const known = await store.recordIndex(orgId);
  const changed = inRecord.filter((f) => known.get(f.path) !== f.sha);

  let batch: RecordFile[] = [];
  let bytes = 0;
  const flush = async () => {
    if (batch.length) await store.saveRecordFiles(orgId, batch);
    batch = [];
    bytes = 0;
  };
  let binaries = 0;
  let big = 0;
  for (let i = 0; i < changed.length; i += FETCH_AT_ONCE) {
    const read = await mapAtOnce(changed.slice(i, i + FETCH_AT_ONCE), FETCH_AT_ONCE, async (f): Promise<RecordFile> => {
      // Over the limit by the tree's own size: listed, never fetched.
      if (f.size !== null && f.size > MAX_RECORD_TEXT_BYTES) return { path: f.path, content: null, sha: f.sha, size: f.size, updatedBy: null };
      const blob = await repo.blobBytes(f.sha);
      const content = blob.length > MAX_RECORD_TEXT_BYTES ? null : textOf(blob);
      return { path: f.path, content, sha: f.sha, size: blob.length, updatedBy: null };
    });
    for (const r of read) {
      if (r.content === null) {
        if (r.size > MAX_RECORD_TEXT_BYTES) big++;
        else binaries++;
      }
      batch.push(r);
      bytes += r.content ? Buffer.byteLength(r.content, 'utf8') : 0;
      if (batch.length >= SAVE_ROWS || bytes >= SAVE_BYTES) await flush();
    }
  }
  await flush();

  const present = new Set(inRecord.map((f) => f.path));
  const gone = [...known.keys()].filter((p) => !present.has(p));
  if (gone.length) await store.removeRecordFiles(orgId, gone);
  await store.setSyncedHead(orgId, head);

  if (changed.length || gone.length) {
    const without = [binaries ? `${binaries} binary` : null, big ? `${big} over ${MAX_RECORD_TEXT_BYTES / 1024 / 1024} MB` : null].filter(Boolean);
    notes.unshift(`record: ${changed.length} files read${without.length ? ` (${without.join(', ')}, listed without text)` : ''}, ${gone.length} gone`);
  }
  return notes;
}
