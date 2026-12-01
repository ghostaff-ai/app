// The record's copy (recordFiles.ts, every-agent-answers-in-chat.md PR 1): the sync reads only what
// changed, keeps text up to 1 MB, lists binaries and bigger files with their size, removes what is
// gone and never touches another organisation's rows.

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MAX_RECORD_PATH, MAX_RECORD_TEXT_BYTES, projectRecord, type RecordFile, type RecordFilesStore, textOf } from '../src/recordFiles';
import type { RecordRepo } from '../src/recordSync';

const ORG = 'org-a';
const OTHER = 'org-b';

const shaOf = (b: Buffer) => createHash('sha1').update(b).digest('hex');

/** A record at one head: files by path, the calls the sync makes on it. */
function fakeRepo(files: Record<string, string | Buffer>, head = 'h1') {
  const state = { head, files: new Map(Object.entries(files).map(([p, c]) => [p, Buffer.isBuffer(c) ? c : Buffer.from(c, 'utf8')])), trees: 0, fetched: [] as string[] };
  const repo = {
    async head() {
      return { branch: 'main', sha: state.head };
    },
    async wholeTree(ref: string) {
      expect(ref).toBe(state.head);
      state.trees++;
      return [...state.files].map(([path, b]) => ({ path, sha: shaOf(b), size: b.length }));
    },
    async blobBytes(sha: string) {
      const hit = [...state.files].find(([, b]) => shaOf(b) === sha);
      if (!hit) throw new Error(`no blob ${sha}`);
      state.fetched.push(hit[0]);
      return hit[1];
    },
  } as unknown as RecordRepo;
  return { repo, state, shaOf };
}

/** The copy in memory, for every organisation, and the head each one was synced at. */
function fakeStore(rows: Record<string, RecordFile[]> = {}) {
  const orgs = new Map<string, Map<string, RecordFile>>(Object.entries(rows).map(([o, files]) => [o, new Map(files.map((f) => [f.path, f]))]));
  const heads = new Map<string, string>();
  const of = (o: string) => {
    if (!orgs.has(o)) orgs.set(o, new Map());
    return orgs.get(o)!;
  };
  const saves: number[] = [];
  const store: RecordFilesStore = {
    syncedHead: async (o) => heads.get(o) ?? null,
    setSyncedHead: async (o, sha) => void heads.set(o, sha),
    recordIndex: async (o) => new Map([...of(o)].map(([p, f]) => [p, f.sha])),
    saveRecordFiles: async (o, files) => {
      saves.push(files.length);
      for (const f of files) of(o).set(f.path, f);
    },
    removeRecordFiles: async (o, paths) => {
      for (const p of paths) of(o).delete(p);
    },
  };
  return { store, of, heads, saves };
}

describe('textOf', () => {
  it('reads UTF-8 text as it is, a byte-order mark included', () => {
    expect(textOf(Buffer.from('Gestoría López\n'))).toBe('Gestoría López\n');
    expect(textOf(Buffer.from('﻿hola'))).toBe('﻿hola');
    expect(textOf(Buffer.alloc(0))).toBe('');
  });

  it('calls binary a NUL anywhere, or bytes that are not UTF-8', () => {
    expect(textOf(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))).toBeNull();
    expect(textOf(Buffer.concat([Buffer.from('x'.repeat(9000)), Buffer.from([0])]))).toBeNull();
    expect(textOf(Buffer.from([0x63, 0x61, 0x66, 0xe9]))).toBeNull(); // «café» in Latin-1
  });
});

describe('projectRecord', () => {
  it('copies the whole record the first time: text with its content, a binary and a file over 1 MB listed without', async () => {
    const big = Buffer.from('y'.repeat(MAX_RECORD_TEXT_BYTES + 1));
    const exact = Buffer.from('z'.repeat(MAX_RECORD_TEXT_BYTES));
    const { repo, state, shaOf } = fakeRepo({
      'contabilidad/2026.beancount': '2026-11-01 * "GCP"\n',
      'memoria/empresa/gestoria.md': 'Gestoría López\n',
      'marca/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]),
      'marketing/datos/enorme.yaml': big,
      'marketing/datos/justo.yaml': exact,
    });
    const db = fakeStore();
    const notes = await projectRecord(db.store, repo, ORG, 'h1');
    const rows = db.of(ORG);
    expect([...rows.keys()].sort()).toEqual(['contabilidad/2026.beancount', 'marca/logo.png', 'marketing/datos/enorme.yaml', 'marketing/datos/justo.yaml', 'memoria/empresa/gestoria.md']);
    expect(rows.get('contabilidad/2026.beancount')).toEqual({ path: 'contabilidad/2026.beancount', content: '2026-11-01 * "GCP"\n', sha: expect.any(String), size: 19, updatedBy: null });
    expect(rows.get('marca/logo.png')).toMatchObject({ content: null, size: 5 });
    expect(rows.get('marketing/datos/enorme.yaml')).toEqual({ path: 'marketing/datos/enorme.yaml', content: null, sha: shaOf(big), size: MAX_RECORD_TEXT_BYTES + 1, updatedBy: null });
    expect(rows.get('marketing/datos/justo.yaml')?.content).toHaveLength(MAX_RECORD_TEXT_BYTES);
    // A file over the limit is known by the tree's size: its blob is never fetched.
    expect(state.fetched).not.toContain('marketing/datos/enorme.yaml');
    expect(db.heads.get(ORG)).toBe('h1');
    expect(notes).toEqual(['record: 5 files read (1 binary, 1 over 1 MB, listed without text), 0 gone']);
  });

  it('reads nothing past the head when the copy is already there', async () => {
    const { repo, state } = fakeRepo({ 'a.md': 'A\n' });
    const db = fakeStore();
    await projectRecord(db.store, repo, ORG, 'h1');
    expect(state.trees).toBe(1);
    expect(await projectRecord(db.store, repo, ORG, 'h1')).toEqual([]);
    expect(state.trees).toBe(1);
  });

  it('fetches only the blob that changed, keeps the rest as they were, and removes a path gone from the record', async () => {
    const { repo, state, shaOf } = fakeRepo({ 'a.md': 'A\n', 'b.md': 'B\n', 'c.md': 'C\n' });
    const db = fakeStore();
    await projectRecord(db.store, repo, ORG, 'h1');
    // A memory write signed its file meanwhile, with the record's own blob.
    db.of(ORG).set('b.md', { ...db.of(ORG).get('b.md')!, updatedBy: 'Dirección (por Ana)' });

    state.head = 'h2';
    state.files.set('a.md', Buffer.from('A, cambiado\n'));
    state.files.delete('c.md');
    state.fetched.length = 0;
    const notes = await projectRecord(db.store, repo, ORG, 'h2');

    expect(state.fetched).toEqual(['a.md']);
    expect([...db.of(ORG).keys()].sort()).toEqual(['a.md', 'b.md']);
    expect(db.of(ORG).get('a.md')).toMatchObject({ content: 'A, cambiado\n', sha: shaOf(Buffer.from('A, cambiado\n')), updatedBy: null });
    expect(db.of(ORG).get('b.md')?.updatedBy).toBe('Dirección (por Ana)');
    expect(db.heads.get(ORG)).toBe('h2');
    expect(notes).toEqual(['record: 1 files read, 1 gone']);
  });

  it('a binary that becomes text gets its content, and text that becomes binary loses it', async () => {
    const { repo, state } = fakeRepo({ 'x.dat': Buffer.from([1, 0, 2]), 'y.txt': 'texto\n' });
    const db = fakeStore();
    await projectRecord(db.store, repo, ORG, 'h1');
    state.head = 'h2';
    state.files.set('x.dat', Buffer.from('ahora texto\n'));
    state.files.set('y.txt', Buffer.from([0xff, 0xfe, 0x00]));
    await projectRecord(db.store, repo, ORG, 'h2');
    expect(db.of(ORG).get('x.dat')?.content).toBe('ahora texto\n');
    expect(db.of(ORG).get('y.txt')).toMatchObject({ content: null, size: 3 });
  });

  it('leaves out a path too long for the copy, and says so', async () => {
    const long = `${'carpeta/'.repeat(Math.ceil(MAX_RECORD_PATH / 8))}x.md`;
    const { repo } = fakeRepo({ [long]: 'x\n', 'a.md': 'A\n' });
    const db = fakeStore();
    const notes = await projectRecord(db.store, repo, ORG, 'h1');
    expect([...db.of(ORG).keys()]).toEqual(['a.md']);
    expect(notes[1]).toContain(`over ${MAX_RECORD_PATH} characters, not copied`);
  });

  it('writes in batches, so a big first copy is not one request', async () => {
    const files = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`notas/${i}.md`, `nota ${i}\n`]));
    const { repo } = fakeRepo(files);
    const db = fakeStore();
    await projectRecord(db.store, repo, ORG, 'h1');
    expect(db.of(ORG).size).toBe(250);
    expect(Math.max(...db.saves)).toBeLessThanOrEqual(104);
    expect(db.saves.length).toBeGreaterThan(1);
  });

  it('never reads or touches another organisation’s copy', async () => {
    const theirs: RecordFile = { path: 'a.md', content: 'de otra organización\n', sha: 'x', size: 21, updatedBy: null };
    const { repo } = fakeRepo({ 'b.md': 'B\n' });
    const db = fakeStore({ [OTHER]: [theirs] });
    await projectRecord(db.store, repo, ORG, 'h1');
    expect([...db.of(OTHER).values()]).toEqual([theirs]);
    expect([...db.of(ORG).keys()]).toEqual(['b.md']);
    expect(db.heads.has(OTHER)).toBe(false);
  });

  it('keeps the head only once the copy is whole, so a failure is read again next time', async () => {
    const { repo } = fakeRepo({ 'a.md': 'A\n' });
    const db = fakeStore();
    db.store.removeRecordFiles = async () => {
      throw new Error('database down');
    };
    db.of(ORG).set('viejo.md', { path: 'viejo.md', content: 'x', sha: 'old', size: 1, updatedBy: null });
    await expect(projectRecord(db.store, repo, ORG, 'h1')).rejects.toThrow('database down');
    expect(db.heads.has(ORG)).toBe(false);
  });
});
