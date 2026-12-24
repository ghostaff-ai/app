// A record and the memory's copy in memory, for the memory's tests (memory.test.ts, memoryEdits.test.ts).

import { COMPANY_STORE, gitBlobSha, type MemoryFile, type MemoryPlace, type MemoryStore } from '../src/memory';
import type { RecordChange, RecordRepo } from '../src/recordSync';

/** A commit's sha by its number, as long as a real one. */
const shaOf = (n: number) => n.toString(16).padStart(40, 'c');

/** A record in memory: files by full path, a head that moves with each commit. */
export function fakeRepo(files: Record<string, string> = {}) {
  const state = { files: { ...files }, head: 1, commits: [] as Array<{ message: string; files: RecordChange[]; sha: string }>, moveOnce: false };
  /** The files as each commit left them, by its sha. */
  const snapshots = new Map<string, Record<string, string>>();
  const repo: RecordRepo = {
    async head() {
      return { branch: 'main', sha: shaOf(state.head) };
    },
    async files() {
      return [];
    },
    async file(path, ref) {
      return (snapshots.get(ref) ?? state.files)[path] ?? null;
    },
    async tree(dir) {
      return Object.keys(state.files)
        .filter((p) => p.startsWith(`${dir}/`))
        .map((p) => ({ path: p.slice(dir.length + 1), sha: gitBlobSha(state.files[p]!) }));
    },
    async wholeTree() {
      return Object.entries(state.files).map(([path, c]) => ({ path, sha: gitBlobSha(c), size: Buffer.byteLength(c) }));
    },
    async blob(sha) {
      const hit = Object.values(state.files).find((c) => gitBlobSha(c) === sha);
      if (hit === undefined) throw new Error(`no blob ${sha}`);
      return hit;
    },
    async blobBytes(sha) {
      return Buffer.from(await this.blob(sha));
    },
    async commit(head, changed, message) {
      if (state.moveOnce) {
        state.moveOnce = false;
        state.head++;
        return null;
      }
      if (head.sha !== shaOf(state.head)) return null;
      for (const f of changed) {
        if (f.content === null) delete state.files[f.path];
        else state.files[f.path] = f.content;
      }
      state.head++;
      state.commits.push({ message, files: changed, sha: shaOf(state.head) });
      snapshots.set(shaOf(state.head), { ...state.files });
      return shaOf(state.head);
    },
    async history(path, _ref, max) {
      return state.commits
        .filter((c) => c.files.some((f) => f.path === path))
        .reverse()
        .slice(0, max)
        .map((c) => ({ sha: c.sha, message: c.message, author: 'ghostaff', date: '2026-12-09T10:00:00Z' }));
    },
  };
  return { repo, state };
}

/** The memory in the record's copy, one map per store. */
export function fakeStore(rows: MemoryFile[] = [], agents: Record<string, MemoryFile[]> = {}) {
  const maps = new Map<string | null, Map<string, MemoryFile>>();
  const of = (p: MemoryPlace) => {
    if (!maps.has(p.agentId)) maps.set(p.agentId, new Map());
    return maps.get(p.agentId)!;
  };
  for (const r of rows) of(COMPANY_STORE).set(r.path, r);
  for (const [agentId, files] of Object.entries(agents)) for (const r of files) of({ agentId, slug: '' }).set(r.path, r);
  const store: MemoryStore = {
    async memoryIndex(_org, place) {
      return [...of(place).values()].map((r) => ({ path: r.path, sha: r.sha, updatedAt: r.updatedAt }));
    },
    async memory(_org, place, path) {
      return of(place).get(path) ?? null;
    },
    async latestMemory(_org, place, max) {
      return [...of(place).values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.path.localeCompare(b.path)).slice(0, max);
    },
    async searchMemory(_org, place, words) {
      return [...of(place).values()].filter((r) => words.every((w) => `${r.path}\n${r.content}`.toLowerCase().includes(w.toLowerCase())));
    },
    async saveMemory(_org, place, files) {
      for (const f of files) of(place).set(f.path, { ...f, updatedAt: '2026-11-26T10:00:00Z' });
    },
    async forgetMemory(_org, place, path) {
      of(place).delete(path);
    },
  };
  return Object.assign(store, { rows: of(COMPANY_STORE), place: of });
}

export const row = (path: string, content: string, updatedBy: string | null = null): MemoryFile => ({ path, content, sha: gitBlobSha(content), updatedAt: '2026-11-20T09:00:00Z', updatedBy });
