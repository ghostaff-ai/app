import { describe, expect, it } from 'vitest';
import type { WidgetSettings } from '@ghostaff/shared';
import { writeWidgetSettings } from '@ghostaff/shared/record';
import { gitBlobSha } from '../src/memory';
import { type KnownWidgetSettings, type PhotoDayRow, type PhotoRow, projectPhotos, type RecordChange, type RecordRepo, type RecordSyncStore } from '../src/recordSync';

// Each agent's photo from its record into `agent_photos` (docs/plans/ongoing/agent-photo.md).

const NOW = new Date('2026-11-27T10:00:00Z');
const GOOD = 'actualizado: 2026-11-27T09:00:00Z\nbloques:\n  - { tipo: cifra, titulo: Activos, valor: 1284 }\n  - { tipo: grafico3d }\n';

/** A record of files by path, each file's blob sha its content's own name. */
function repo(files: Record<string, string>, opts: { treeFails?: boolean } = {}): RecordRepo & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    async tree(dir: string) {
      if (opts.treeFails) throw new Error('tree agentes (too many files)');
      return Object.entries(files)
        .filter(([p]) => p.startsWith(`${dir}/`))
        .map(([p, c]) => ({ path: p.slice(dir.length + 1), sha: `sha-${c.length}-${p}` }));
    },
    async file(path: string) {
      reads.push(path);
      return files[path] ?? null;
    },
  } as unknown as RecordRepo & { reads: string[] };
}

function store(known: Record<string, string> = {}, settings: Record<string, KnownWidgetSettings> = {}, knownDays: Record<string, string> = {}) {
  const days: PhotoDayRow[] = [];
  const daysGone: string[] = [];
  const daysFailed: string[] = [];
  const set: PhotoRow[] = [];
  const settingsSet: Array<[string, WidgetSettings, string | null]> = [];
  const failed: Array<[string, string]> = [];
  const removed: string[] = [];
  const s = {
    instructedAgents: async () => [
      { id: 'a-prod', slug: 'producto', task: null, taskInRecord: false, taskUnwritten: false },
      { id: 'a-seo', slug: 'seo', task: null, taskInRecord: false, taskUnwritten: false },
    ],
    photoShas: async () => new Map(Object.entries(known)),
    photoSettings: async () => new Map(Object.entries(settings)),
    setPhotoSettings: async (agentId: string, w: WidgetSettings, sha: string | null) => void settingsSet.push([agentId, w, sha]),
    setPhoto: async (p: PhotoRow) => void set.push(p),
    failPhoto: async (_o: string, agentId: string, _sha: string, why: string) => void failed.push([agentId, why]),
    removePhoto: async (agentId: string) => void removed.push(agentId),
    photoDayShas: async () => new Map(Object.entries(knownDays)),
    setPhotoDay: async (d: PhotoDayRow) => void days.push(d),
    failPhotoDay: async (_o: string, agentId: string, day: string) => void daysFailed.push(`${agentId}/${day}`),
    removePhotoDay: async (agentId: string, day: string) => void daysGone.push(`${agentId}/${day}`),
  } as unknown as RecordSyncStore;
  return { s, set, failed, removed, settingsSet, days, daysGone, daysFailed };
}

describe('an agent’s days', () => {
  it('reads the days that changed, says which it can’t read, and takes out the ones that are gone', async () => {
    const files = { 'agentes/producto/dias/2026-11-26.yaml': GOOD, 'agentes/producto/dias/2026-11-27.yaml': 'bloques: [', 'agentes/producto/dias/2026-11-25.yaml': GOOD, 'agentes/producto/dias/2026-02-31.yaml': GOOD, 'agentes/otro/dias/2026-11-26.yaml': GOOD };
    const r = repo(files);
    const same = (await r.tree('agentes', 'head1')).find((f) => f.path.endsWith('2026-11-25.yaml'))!.sha;
    const db = store({}, {}, { 'a-prod/2026-11-25': same, 'a-prod/2026-11-20': 'old' });
    const notes = await projectPhotos(db.s, r, 'org-1', 'head1', NOW);
    expect(db.days.map((d) => [d.agentId, d.day, d.blocks.length])).toEqual([['a-prod', '2026-11-26', 1]]);
    expect(db.daysFailed).toEqual(['a-prod/2026-11-27']);
    expect(db.daysGone).toEqual(['a-prod/2026-11-20']);
    expect(notes).toContain('producto: day 2026-11-26, 1 blocks, 1 skipped');
  });
});

describe('projectPhotos', () => {
  it('reads an agent’s photo into its row, the blocks it can draw and the ones it skipped', async () => {
    const db = store();
    const notes = await projectPhotos(db.s, repo({ 'agentes/producto/foto.yaml': GOOD, 'agentes/producto/AGENTS.md': '# x' }), 'org-1', 'head1', NOW);
    expect(db.set).toHaveLength(1);
    expect(db.set[0]).toMatchObject({ orgId: 'org-1', agentId: 'a-prod', updatedAt: '2026-11-27T09:00:00.000Z' });
    expect(db.set[0]!.blocks).toEqual([{ kind: 'figure', title: 'Activos', value: 1284, unit: null, change: null, period: null }]);
    expect(db.set[0]!.skipped).toHaveLength(1);
    expect(notes).toEqual(['producto: photo, 1 blocks, 1 skipped']);
  });

  it('reads a file again only when its blob changed', async () => {
    const files = { 'agentes/producto/foto.yaml': GOOD };
    const r = repo(files);
    const sha = (await r.tree('agentes', 'head1'))[0]!.sha;
    const db = store({ 'a-prod': sha });
    expect(await projectPhotos(db.s, r, 'org-1', 'head1', NOW)).toEqual([]);
    expect(r.reads).toEqual([]);
  });

  it('keeps the last good photo when the file can’t be read, saying why', async () => {
    const db = store();
    const notes = await projectPhotos(db.s, repo({ 'agentes/producto/foto.yaml': 'bloques: [' }), 'org-1', 'head1', NOW);
    expect(db.set).toEqual([]);
    expect(db.failed[0]![0]).toBe('a-prod');
    expect(db.failed[0]![1]).toMatch(/YAML/);
    expect(notes[0]).toMatch(/^producto: photo not read/);
  });

  it('removes a photo whose file is gone, and leaves alone an agent that never had one', async () => {
    const db = store({ 'a-prod': 'old' });
    expect(await projectPhotos(db.s, repo({}), 'org-1', 'head1', NOW)).toEqual(['producto: photo gone']);
    expect(db.removed).toEqual(['a-prod']);
  });

  it('never fails the sync: a record it can’t list is one line of the summary', async () => {
    const db = store();
    expect(await projectPhotos(db.s, repo({}, { treeFails: true }), 'org-1', 'head1', NOW)).toEqual(['photos not read: tree agentes (too many files)']);
  });
});

describe('people’s widget settings in the sync (widget-look.md)', () => {
  const SETTINGS: WidgetSettings = { order: [], widgets: [{ kind: 'figure', title: 'Activos', color: 'pink' }] };
  const FILE = writeWidgetSettings(SETTINGS);

  /** A record whose blobs are git's, that takes commits on its head. */
  function gitRepo(files: Record<string, string>) {
    const commits: Array<{ files: RecordChange[]; message: string }> = [];
    const r = {
      async tree(dir: string) {
        return Object.entries(files)
          .filter(([p]) => p.startsWith(`${dir}/`))
          .map(([p, c]) => ({ path: p.slice(dir.length + 1), sha: gitBlobSha(c) }));
      },
      async file(path: string) {
        return files[path] ?? null;
      },
      async head() {
        return { branch: 'main', sha: 'head1' };
      },
      async commit(_h: unknown, changes: RecordChange[], message: string) {
        for (const c of changes) if (c.content !== null) files[c.path] = c.content;
        commits.push({ files: changes, message });
        return `c${commits.length}`;
      },
    } as unknown as RecordRepo;
    return { r, commits, files };
  }
  const photo = { 'agentes/producto/foto.yaml': GOOD };
  const known = { 'a-prod': gitBlobSha(GOOD) };

  it('leaves alone the file the engine wrote', async () => {
    const g = gitRepo({ ...photo, 'agentes/producto/foto-ajustes.yaml': FILE });
    const db = store(known, { 'a-prod': { settings: SETTINGS, sha: gitBlobSha(FILE) } });
    expect(await projectPhotos(db.s, g.r, 'org-1', 'head1', NOW)).toEqual([]);
    expect(g.commits).toEqual([]);
  });

  it('puts back a version an agent pushed, committed and projected', async () => {
    const g = gitRepo({ ...photo, 'agentes/producto/foto-ajustes.yaml': 'widgets: []\n' });
    const db = store(known, { 'a-prod': { settings: SETTINGS, sha: gitBlobSha(FILE) } });
    expect(await projectPhotos(db.s, g.r, 'org-1', 'head1', NOW)).toEqual(['producto: widget settings put back']);
    expect(g.commits[0]!.message).toBe('foto: Ghostaff restaura los ajustes de los widgets (producto)');
    expect(g.files['agentes/producto/foto-ajustes.yaml']).toBe(FILE);
    expect(db.settingsSet).toEqual([['a-prod', SETTINGS, gitBlobSha(FILE)]]);
  });

  it('puts back a file an agent deleted', async () => {
    const g = gitRepo({ ...photo });
    const db = store(known, { 'a-prod': { settings: SETTINGS, sha: gitBlobSha(FILE) } });
    expect(await projectPhotos(db.s, g.r, 'org-1', 'head1', NOW)).toEqual(['producto: widget settings put back']);
    expect(g.files['agentes/producto/foto-ajustes.yaml']).toBe(FILE);
  });

  it('adopts a file it never saw, and does nothing for an agent without a photo row', async () => {
    const g = gitRepo({ ...photo, 'agentes/producto/foto-ajustes.yaml': FILE, 'agentes/seo/foto-ajustes.yaml': FILE });
    const db = store(known, { 'a-prod': { settings: { order: [], widgets: [] }, sha: null } });
    expect(await projectPhotos(db.s, g.r, 'org-1', 'head1', NOW)).toEqual(['producto: widget settings adopted']);
    expect(db.settingsSet).toEqual([['a-prod', SETTINGS, gitBlobSha(FILE)]]);
    expect(g.commits).toEqual([]);
  });
});
