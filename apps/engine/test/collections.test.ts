import { describe, expect, it } from 'vitest';
import {
  COLLECTION_VIEW,
  COLLECTION_WRITE,
  collectionLines,
  type CollectionProjection,
  collectionTools,
  type MoveRef,
  projectCollections,
  type WrittenMove,
  type StoredCollection,
  type StoredCollectionMove,
} from '../src/collections';
import type { RecordRepo } from '../src/recordSync';

// Each agent's collections from its record into `collections` and `collection_items`, and the moves
// back (docs/plans/ongoing/sede-and-trays.md, PR 3).

const PATH = 'agentes/comercial/colecciones/organizadores.yaml';

const ORGS = `# Lo escribe Comercial
titulo: Organizadores
fases:
  - { id: identificado, nombre: Identificado }
  - { id: contactado, nombre: Contactado }
  - { id: activo, nombre: Activo }
filtros: [provincia]
elementos:
  - id: club
    titulo: Club Amantes del Mus
    fase: identificado
    datos: { provincia: Madrid }
  - id: pena
    titulo: Peña Norte
    fase: contactado
  - { id: roto, titulo: Roto, fase: perdida }
`;

/** A record of files by path; a blob's sha names its content, so a change is a new sha. */
function repo(files: Record<string, string>, opts: { moves?: number } = {}) {
  const blobs = new Map<string, string>();
  const shaOf = (p: string, c: string) => {
    const sha = `${p}@${c.length}:${[...c].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7)}`;
    blobs.set(sha, c);
    return sha;
  };
  const reads: string[] = [];
  const commits: Array<{ message: string; files: Array<{ path: string; content: string | null }> }> = [];
  let moves = opts.moves ?? 0;
  const r = {
    async head() {
      return { branch: 'main', sha: `head${commits.length}` };
    },
    async tree(dir: string) {
      return Object.entries(files)
        .filter(([p]) => p.startsWith(`${dir}/`))
        .map(([p, c]) => ({ path: p.slice(dir.length + 1), sha: shaOf(p, c) }));
    },
    async blob(sha: string) {
      reads.push(sha);
      return blobs.get(sha)!;
    },
    async file(path: string) {
      return files[path] ?? null;
    },
    async files(dir: string) {
      return Object.entries(files)
        .filter(([p]) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes('/'))
        .map(([p, content]) => ({ name: p.slice(dir.length + 1), content }));
    },
    async commit(_head: unknown, changed: Array<{ path: string; content: string | null }>, message: string) {
      if (moves-- > 0) return null;
      commits.push({ message, files: changed });
      for (const f of changed) if (f.content !== null) files[f.path] = f.content;
      return `c${commits.length}`;
    },
  };
  return { r: r as unknown as RecordRepo, reads, commits, shaOf };
}

function store(stored: StoredCollection[] = [], agents = [{ id: 'a-com', slug: 'comercial', task: null, taskInRecord: false, taskUnwritten: false }]) {
  const set: CollectionProjection[] = [];
  const failed: Array<[string, string, string]> = [];
  const removed: string[] = [];
  const marked: WrittenMove[] = [];
  const cleared: MoveRef[] = [];
  const s = {
    instructedAgents: async () => agents,
    collections: async () => stored,
    setCollection: async (c: CollectionProjection) => void set.push(c),
    failCollection: async (id: string, sha: string, why: string) => void failed.push([id, sha, why]),
    removeCollection: async (id: string) => void removed.push(id),
    markCollectionWrittenBack: async (w: WrittenMove[]) => void marked.push(...w),
    clearCollectionMoves: async (m: MoveRef[]) => void cleared.push(...m),
  };
  return { s, set, failed, removed, marked, cleared };
}

const move = (itemId: string, from: string, to: string, more: Partial<StoredCollectionMove> = {}): StoredCollectionMove => ({
  rowId: `row-${itemId}`,
  itemId,
  from,
  to,
  byName: 'Ana',
  at: '2026-12-09T17:05:00Z',
  writtenBack: false,
  ...more,
});

describe('projectCollections', () => {
  it('projects a new collection with every item and its file stage, naming what it skipped', async () => {
    const db = store();
    const out = await projectCollections(db.s, repo({ [PATH]: ORGS }).r, 'org-1', 'head0');
    expect(db.set).toHaveLength(1);
    const c = db.set[0]!;
    expect([c.name, c.title, c.filters, c.stages.map((s) => s.id)]).toEqual(['organizadores', 'Organizadores', ['provincia'], ['identificado', 'contactado', 'activo']]);
    expect(c.items.map((i) => [i.itemId, i.position, i.stage])).toEqual([
      ['club', 0, 'identificado'],
      ['pena', 1, 'contactado'],
    ]);
    expect(c.items[0]!.content).toEqual({ title: 'Club Amantes del Mus', detail: null, tags: [], figure: null, link: null, data: { provincia: 'Madrid' }, moved: null });
    expect(c.skipped).toEqual([{ index: 2, reason: '«roto»: fase «perdida» no es una de las fases' }]);
    expect(out).toEqual({ notes: ['comercial/organizadores: collection, 2 items, 1 skipped'], changes: [], written: [], collections: [] });
  });

  it('reads nothing again while the file is the same and no move waits', async () => {
    const { r, reads, shaOf } = repo({ [PATH]: ORGS });
    const db = store([{ id: 'c1', agentId: 'a-com', name: 'organizadores', sha: shaOf(PATH, ORGS), moves: [move('club', 'identificado', 'activo', { writtenBack: true })] }]);
    await projectCollections(db.s, r, 'org-1', 'head0');
    expect(reads).toEqual([]);
    expect(db.set).toEqual([]);
    expect(db.cleared).toEqual([]);
  });

  it('writes a waiting move into the file, keeping the agent’s comments, signed and in Madrid’s time', async () => {
    const { r, shaOf } = repo({ [PATH]: ORGS });
    const db = store([{ id: 'c1', agentId: 'a-com', name: 'organizadores', sha: shaOf(PATH, ORGS), moves: [move('club', 'identificado', 'activo'), move('pena', 'contactado', 'identificado', { byName: null })] }]);
    const out = await projectCollections(db.s, r, 'org-1', 'head0');
    expect(out.written).toEqual([
      { rowId: 'row-club', at: '2026-12-09T17:05:00Z', stage: 'activo' },
      { rowId: 'row-pena', at: '2026-12-09T17:05:00Z', stage: 'identificado' },
    ]);
    expect(out.collections).toEqual(['comercial/organizadores']);
    const file = out.changes[0]!.content!;
    expect(out.changes[0]!.path).toBe(PATH);
    expect(file).toContain('# Lo escribe Comercial');
    expect(file).toContain('  - id: club\n    titulo: Club Amantes del Mus\n    fase: activo\n    datos: { provincia: Madrid }\n    movido:\n      desde: identificado\n      por: Ana\n      fecha: 2026-12-09T18:05:00+01:00\n');
    expect(file).toContain('por: Alguien del equipo');
    expect(db.set).toEqual([]);
  });

  it('the record wins: a move the agent overtook, or made itself, is cleared; one to a stage gone, or an item gone, is dropped', async () => {
    const before = ORGS.replace('fase: contactado', 'fase: activo');
    const { r } = repo({ [PATH]: before.replace('  - id: club\n    titulo: Club Amantes del Mus\n    fase: identificado\n    datos: { provincia: Madrid }\n', '') });
    const db = store([
      {
        id: 'c1',
        agentId: 'a-com',
        name: 'organizadores',
        sha: 'old',
        moves: [move('pena', 'contactado', 'identificado'), move('club', 'identificado', 'activo'), move('otro', 'activo', 'activo', { writtenBack: true })],
      },
    ]);
    const out = await projectCollections(db.s, r, 'org-1', 'head0');
    expect(out.notes).toEqual([
      'conflict on comercial/organizadores/pena: app moved it to identificado, the agent to activo; kept the record\'s',
      'comercial/organizadores: move of club dropped: the item left the file',
      'comercial/organizadores: collection, 1 items, 1 skipped',
    ]);
    expect(db.cleared.map((m) => m.rowId)).toEqual(['row-pena', 'row-otro']);
    expect(out.changes).toEqual([]);

    const same = store([{ id: 'c1', agentId: 'a-com', name: 'organizadores', sha: 'old', moves: [move('pena', 'contactado', 'activo'), move('club', 'identificado', 'cerrado')] }]);
    const out2 = await projectCollections(same.s, repo({ [PATH]: before }).r, 'org-1', 'head0');
    expect(same.cleared.map((m) => m.rowId)).toEqual(['row-pena', 'row-club']);
    expect(out2.notes).toContain('comercial/organizadores: move of club dropped: the collection no longer has cerrado');
    expect(out2.changes).toEqual([]);
  });

  it('reads at most five collections an agent, those it already has first', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 6; i++) files[`agentes/comercial/colecciones/a${i}.yaml`] = ORGS;
    files[PATH] = ORGS;
    const db = store([{ id: 'c1', agentId: 'a-com', name: 'organizadores', sha: 'old', moves: [] }]);
    const out = await projectCollections(db.s, repo(files).r, 'org-1', 'head0');
    expect(out.notes[0]).toBe('comercial: collections past 5 not read (a4, a5)');
    expect(db.set.map((c) => c.name)).toEqual(['organizadores', 'a0', 'a1', 'a2', 'a3']);
    expect(db.removed).toEqual([]);
  });

  it('removes a collection whose file or agent is gone, and keeps what it had when the file can’t be read', async () => {
    const db = store([
      { id: 'c1', agentId: 'a-com', name: 'viejo', sha: 'x', moves: [] },
      { id: 'c2', agentId: 'a-ida', name: 'otra', sha: 'x', moves: [] },
      { id: 'c3', agentId: 'a-com', name: 'organizadores', sha: 'x', moves: [] },
    ]);
    const out = await projectCollections(db.s, repo({ [PATH]: 'titulo: [' }).r, 'org-1', 'head0');
    expect(db.removed).toEqual(['c2', 'c1']);
    expect(db.failed[0]![0]).toBe('c3');
    expect(out.notes).toContain('collection otra gone: its agent has no folder');
    expect(out.notes.some((n) => n.startsWith('comercial/organizadores: collection not read'))).toBe(true);
  });

  it('never fails the sync', async () => {
    const db = store();
    db.s.collections = async () => {
      throw new Error('down');
    };
    expect(await projectCollections(db.s, repo({}).r, 'org-1', 'head0')).toEqual({ notes: ['collections not read: down'], changes: [], written: [], collections: [] });
  });
});

describe('collectionTools', () => {
  const ctx = { orgId: 'org-1', agentId: 'a-com', agentName: 'Comercial', slug: 'comercial', userId: 'u-ana' };
  const deps = (db: ReturnType<typeof store>) => ({ store: db.s, memberName: async () => 'Ana' });
  const NEW = 'titulo: Organizadores\nfases: [{ id: a, nombre: A }, { id: b, nombre: B }]\nelementos:\n  - { id: club, titulo: Club, fase: a }\n';
  const MOVED = 'titulo: Organizadores\nfases: [{ id: a, nombre: A }, { id: b, nombre: B }]\nelementos:\n  - { id: club, titulo: Club, fase: b, movido: { desde: a, por: Ana, fecha: "2026-12-09T18:05:00+01:00" } }\n';

  it('tells a chat agent how to keep its collections', () => {
    expect(collectionLines().join('\n')).toContain(`Míralas con ${COLLECTION_VIEW} y guárdalas con ${COLLECTION_WRITE}`);
  });

  it('lists the collections by stage, or says there are none, and reads one whole', async () => {
    const db = store();
    expect((await collectionTools(deps(db), repo({}).r, ctx).run(COLLECTION_VIEW, {})).content).toContain('Aún no tienes colecciones');
    const t = collectionTools(deps(db), repo({ [PATH]: ORGS }).r, ctx);
    expect((await t.run(COLLECTION_VIEW, {})).content).toBe('- organizadores: «Organizadores», Identificado 1, Contactado 1, Activo 0; 1 mal escritos');
    const one = (await t.run(COLLECTION_VIEW, { nombre: 'organizadores' })).content;
    expect(one).toContain('# Lo escribe Comercial');
    expect(one).toMatch(/desde 1\):\n- el elemento \d+: .+$/);
  });

  it('commits a good collection signed for whom it works, and projects it at once', async () => {
    const db = store();
    const { r, commits } = repo({});
    const out = await collectionTools(deps(db), r, ctx).run(COLLECTION_WRITE, { nombre: 'organizadores', yaml: NEW });
    expect(out).toEqual({ content: 'Guardada: «Organizadores», 1 elemento. Ya se ve junto a tus widgets.', isError: false });
    expect(commits).toEqual([{ message: `colecciones: ${PATH} (Comercial (por Ana))`, files: [{ path: PATH, content: NEW }] }]);
    expect(db.set.map((c) => c.name)).toEqual(['organizadores']);
  });

  it('lets the agent keep or clear a `movido`, never make one up, and saves nothing with an item wrong', async () => {
    const db = store();
    const { r, commits } = repo({ [PATH]: MOVED });
    const t = collectionTools(deps(db), r, ctx);
    const forged = await t.run(COLLECTION_WRITE, { nombre: 'organizadores', yaml: MOVED.replace('por: Ana', 'por: Pepe') });
    expect(forged.content).toContain('`movido` lo escribe Ghostaff');
    const bad = await t.run(COLLECTION_WRITE, { nombre: 'organizadores', yaml: `${NEW}  - { id: roto, titulo: R }\n` });
    expect(bad.content).toBe('No la guardo, el elemento 2: «roto»: falta fase. Corrígelo y vuelve a guardarla entera.');
    expect(commits).toEqual([]);
    expect((await t.run(COLLECTION_WRITE, { nombre: 'organizadores', yaml: MOVED })).isError).toBe(false);
    expect((await t.run(COLLECTION_WRITE, { nombre: 'organizadores', yaml: NEW })).isError).toBe(false);
    expect(commits).toHaveLength(2);
  });

  it('refuses a sixth collection', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 5; i++) files[`agentes/comercial/colecciones/a${i}.yaml`] = NEW;
    const out = await collectionTools(deps(store()), repo(files).r, ctx).run(COLLECTION_WRITE, { nombre: 'otra', yaml: NEW });
    expect(out).toEqual({ content: 'No la guardo: ya tienes 5 colecciones.', isError: true });
  });
});
