import { readTray } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import type { RecordRepo } from '../src/recordSync';
import { projectTrays, type StoredTray, type StoredTrayAnswer, TRAY_VIEW, TRAY_WRITE, trayLines, type TrayProjection, trayTools } from '../src/trays';

// Each agent's trays from its record into `trays` and `tray_items`, and back (docs/plans/ongoing/sede-and-trays.md, PR 2).

const RADAR = `# Lo escribe Comercial
titulo: Radar
acciones:
  - { id: embudo, etiqueta: Al embudo }
  - { id: descartar, etiqueta: Descartar }
elementos:
  - id: asesmus
    titulo: Asesmus en Araba
    etiquetas: [Recurrente]
  - id: club-norte
    titulo: Club Norte
  - id: ya-visto
    titulo: Ya visto
    respuesta: { accion: descartar, por: Álvaro, fecha: '2026-12-08T10:00:00+01:00' }
  - { id: roto }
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

function store(stored: StoredTray[] = [], agents = [{ id: 'a-com', slug: 'comercial', task: null, taskInRecord: false, taskUnwritten: false }]) {
  const set: TrayProjection[] = [];
  const failed: Array<[string, string, string]> = [];
  const removed: string[] = [];
  const marked: string[] = [];
  const markedPerPerson: boolean[] = [];
  const s = {
    instructedAgents: async () => agents,
    trays: async () => stored,
    setTray: async (t: TrayProjection) => void set.push(t),
    failTray: async (id: string, sha: string, why: string) => void failed.push([id, sha, why]),
    removeTray: async (id: string) => void removed.push(id),
    markTrayWrittenBack: async (w: Array<{ rowId: string; at: string; perPerson: boolean }>) => {
      marked.push(...w.map((x) => x.rowId));
      markedPerPerson.push(...w.map((x) => x.perPerson));
    },
  };
  return { s, set, failed, removed, marked, markedPerPerson };
}

const answer = (itemId: string, more: Partial<StoredTrayAnswer> = {}): StoredTrayAnswer => ({
  rowId: `row-${itemId}`,
  itemId,
  action: 'embudo',
  note: null,
  byName: 'Jaime Rubio',
  byId: 'u-jaime',
  at: '2026-12-09T17:02:00Z',
  writtenBack: false,
  perPerson: false,
  ...more,
});

const PATH = 'agentes/comercial/bandejas/radar.yaml';

describe('projectTrays', () => {
  it('reads a new tray and its waiting items in order, naming what it skipped; an answered one shows to nobody', async () => {
    const db = store();
    const { r } = repo({ [PATH]: RADAR, 'agentes/comercial/foto.yaml': 'bloques: []\n', 'agentes/comercial/bandejas/notas.md': 'x' });
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(db.set).toHaveLength(1);
    expect(db.set[0]).toMatchObject({ orgId: 'org-1', agentId: 'a-com', name: 'radar', title: 'Radar', explanation: null, perPerson: false, reopen: [], reopenPerPerson: [] });
    expect(db.set[0]!.actions).toEqual([
      { id: 'embudo', label: 'Al embudo' },
      { id: 'descartar', label: 'Descartar' },
    ]);
    expect(db.set[0]!.items).toEqual([
      { itemId: 'asesmus', position: 0, content: { title: 'Asesmus en Araba', detail: null, text: null, link: null, tags: ['Recurrente'] } },
      { itemId: 'club-norte', position: 1, content: { title: 'Club Norte', detail: null, text: null, link: null, tags: [] } },
    ]);
    expect(db.set[0]!.skipped).toEqual([{ index: 3, reason: '«roto»: falta titulo' }]);
    expect(out).toEqual({ notes: ['comercial/radar: tray, 2 waiting, 1 skipped'], changes: [], written: [], trays: [] });
  });

  it('reads a file again only when its blob changed or an answer waits to be written', async () => {
    const { r, reads, shaOf } = repo({ [PATH]: RADAR });
    const db = store([{ id: 't1', agentId: 'a-com', name: 'radar', sha: shaOf(PATH, RADAR), answers: [answer('ya-visto', { writtenBack: true })] }]);
    expect(await projectTrays(db.s, r, 'org-1', 'head0')).toEqual({ notes: [], changes: [], written: [], trays: [] });
    expect(reads).toEqual([]);
    expect(db.set).toEqual([]);
  });

  it('writes the answers given in the app into the file, for the write-back commit', async () => {
    const { r, shaOf } = repo({ [PATH]: RADAR });
    const db = store([
      { id: 't1', agentId: 'a-com', name: 'radar', sha: shaOf(PATH, RADAR), answers: [answer('asesmus', { note: 'Habla con el delegado' }), answer('club-norte', { action: 'descartar', byName: null })] },
    ]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(db.set).toEqual([]);
    expect(out.written).toEqual([
      { rowId: 'row-asesmus', at: '2026-12-09T17:02:00Z', perPerson: false },
      { rowId: 'row-club-norte', at: '2026-12-09T17:02:00Z', perPerson: false },
    ]);
    expect(out.trays).toEqual(['comercial/radar']);
    expect(out.changes).toHaveLength(1);
    expect(out.changes[0]!.path).toBe(PATH);
    const written = out.changes[0]!.content!;
    expect(written).toContain('# Lo escribe Comercial');
    expect(written).toContain('  - id: asesmus\n    titulo: Asesmus en Araba\n    etiquetas: [ Recurrente ]\n    respuesta:\n      accion: embudo\n      nota: Habla con el delegado\n      por: Jaime Rubio\n      fecha: 2026-12-09T18:02:00+01:00\n');
    expect(written).toContain('    respuesta:\n      accion: descartar\n      por: Alguien del equipo\n');
  });

  it('keeps the record’s answer over the app’s, and drops an answer to an item gone or an action the tray no longer has', async () => {
    const changedRadar = RADAR.replace('{ id: descartar, etiqueta: Descartar }', '{ id: archivar, etiqueta: Archivar }');
    const { r } = repo({ [PATH]: changedRadar });
    const db = store([
      {
        id: 't1',
        agentId: 'a-com',
        name: 'radar',
        sha: 'old',
        answers: [answer('ya-visto'), answer('se-fue'), answer('club-norte', { action: 'descartar' }), answer('asesmus', { writtenBack: true })],
      },
    ]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    // Club Norte's answer took an action that is gone, and Asesmus' was taken by the agent and asked again: both wait again.
    expect(db.set[0]!.reopen).toEqual(['club-norte', 'asesmus']);
    expect(out.changes).toEqual([]);
    expect(out.notes).toEqual([
      "conflict on comercial/radar/ya-visto: app said embudo, the record has its answer; kept the record's",
      'comercial/radar: answer to se-fue dropped: the item left the file',
      'comercial/radar: answer to club-norte asked again: the tray no longer has descartar',
      'comercial/radar: tray, 2 waiting, 1 skipped',
    ]);
  });

  it('says why it asks again an answer whose action is gone, also with the same file', async () => {
    const { r, shaOf } = repo({ [PATH]: RADAR });
    const db = store([{ id: 't1', agentId: 'a-com', name: 'radar', sha: shaOf(PATH, RADAR), answers: [answer('asesmus', { action: 'archivar' })] }]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(db.set[0]!.reopen).toEqual(['asesmus']);
    expect(out.changes).toEqual([]);
    expect(out.notes).toEqual(['comercial/radar: answer to asesmus asked again: the tray no longer has archivar', 'comercial/radar: tray, 2 waiting, 1 skipped']);
  });

  it('removes a tray whose file is gone, or whose agent has no folder any more', async () => {
    const db = store([
      { id: 't1', agentId: 'a-com', name: 'radar', sha: 's', answers: [] },
      { id: 't2', agentId: 'a-old', name: 'piezas', sha: 's', answers: [] },
    ]);
    const out = await projectTrays(db.s, repo({}).r, 'org-1', 'head0');
    expect(db.removed.sort()).toEqual(['t1', 't2']);
    expect(out.notes).toEqual(['tray piezas gone: its agent has no folder', 'comercial: tray radar gone']);
  });

  it('reads at most ten trays an agent, those it already has first, so a new file never takes one people use', async () => {
    const files: Record<string, string> = {};
    const tray = 'titulo: B\nacciones: [{ id: a, etiqueta: A }, { id: b, etiqueta: B }]\n';
    for (let i = 0; i < 11; i++) files[`agentes/comercial/bandejas/b${String(i).padStart(2, '0')}.yaml`] = tray;
    files[PATH] = tray;
    // radar sorts last, but it is there already, with an answer waiting.
    const db = store([{ id: 't1', agentId: 'a-com', name: 'radar', sha: 'old', answers: [] }]);
    const out = await projectTrays(db.s, repo(files).r, 'org-1', 'head0');
    expect(out.notes[0]).toBe('comercial: trays past 10 not read (b09, b10)');
    expect(db.removed).toEqual([]);
    expect(db.set.map((t) => t.name)).toEqual(['radar', 'b00', 'b01', 'b02', 'b03', 'b04', 'b05', 'b06', 'b07', 'b08']);
  });

  it('says why a file can’t be read, and keeps what the tray had', async () => {
    const db = store([{ id: 't1', agentId: 'a-com', name: 'radar', sha: 'old', answers: [answer('asesmus')] }]);
    const out = await projectTrays(db.s, repo({ [PATH]: 'titulo: [' }).r, 'org-1', 'head0');
    expect(db.failed[0]![0]).toBe('t1');
    expect(db.failed[0]![2]).toMatch(/YAML/);
    expect(db.set).toEqual([]);
    expect(out.changes).toEqual([]);
    expect(out.notes[0]).toMatch(/^comercial\/radar: tray not read/);
  });

  it('never fails the sync: a store it can’t read is one line of the summary', async () => {
    const db = store();
    db.s.trays = async () => {
      throw new Error('down');
    };
    expect(await projectTrays(db.s, repo({}).r, 'org-1', 'head0')).toEqual({ notes: ['trays not read: down'], changes: [], written: [], trays: [] });
  });
});

// A tray where each person answers for themselves (docs/decisions/tray-answers-per-person.md).
const NOVEDADES = `titulo: Novedades
cada_uno: true
acciones:
  - { id: visto, etiqueta: Visto }
  - { id: comentar, etiqueta: Comentar, pide_nota: true }
elementos:
  - id: pantalla-1
    titulo: Pantalla nueva
  - id: pantalla-2
    titulo: Otra pantalla
    respuestas:
      - { accion: visto, por: Ana, fecha: '2026-12-08T10:00:00+01:00' }
`;

const NOV = 'agentes/comercial/bandejas/novedades.yaml';

/** One person's answer, a row of tray_item_answers. */
const mine = (itemId: string, byName: string | null, more: Partial<StoredTrayAnswer> = {}): StoredTrayAnswer =>
  answer(itemId, { rowId: `row-${itemId}-${byName}`, byName, byId: `u-${byName}`, action: 'visto', perPerson: true, ...more });

describe('projectTrays, a tray where each person answers', () => {
  it('writes every person’s answer to one item into its respuestas, in the order they answered, in one change', async () => {
    const { r, shaOf } = repo({ [NOV]: NOVEDADES });
    const db = store([
      {
        id: 't1',
        agentId: 'a-com',
        name: 'novedades',
        sha: shaOf(NOV, NOVEDADES),
        answers: [mine('pantalla-1', 'Álvaro', { action: 'comentar', note: 'Me gusta', at: '2026-12-09T17:05:00Z' }), mine('pantalla-1', ' Jaime Rubio ', { at: '2026-12-09T17:02:00Z' })],
      },
    ]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(db.set).toEqual([]);
    expect(out.notes).toEqual([]);
    expect(out.trays).toEqual(['comercial/novedades']);
    expect(out.written).toEqual([
      { rowId: 'row-pantalla-1- Jaime Rubio ', at: '2026-12-09T17:02:00Z', perPerson: true },
      { rowId: 'row-pantalla-1-Álvaro', at: '2026-12-09T17:05:00Z', perPerson: true },
    ]);
    expect(out.changes).toHaveLength(1);
    const written = out.changes[0]!.content!;
    expect(written).toContain('  - id: pantalla-1\n    titulo: Pantalla nueva\n    respuestas:\n      - accion: visto\n        por: Jaime Rubio\n');
    expect(written).not.toContain('respuesta:');
    expect(readTray(written).items.map((i) => [i.id, i.answers])).toEqual([
      [
        'pantalla-1',
        [
          { accion: 'visto', por: 'Jaime Rubio', fecha: '2026-12-09T18:02:00+01:00' },
          { accion: 'comentar', nota: 'Me gusta', por: 'Álvaro', fecha: '2026-12-09T18:05:00+01:00' },
        ],
      ],
      ['pantalla-2', [{ accion: 'visto', por: 'Ana', fecha: '2026-12-08T10:00:00+01:00' }]],
    ]);
  });

  it('keeps the record’s answer of a person already in the file, and marks theirs as the agent’s', async () => {
    const { r, shaOf } = repo({ [NOV]: NOVEDADES });
    const db = store([{ id: 't1', agentId: 'a-com', name: 'novedades', sha: shaOf(NOV, NOVEDADES), answers: [mine('pantalla-2', 'Ana', { action: 'comentar', note: 'Otra vez' })] }]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(out.changes).toEqual([]);
    expect(out.written).toEqual([]);
    expect(out.notes).toEqual(["conflict on comercial/novedades/pantalla-2: Ana said comentar in the app, the record has their answer; kept the record's"]);
    // In the file already: it stays hidden from her, and is never written twice.
    expect(db.marked).toEqual(['row-pantalla-2-Ana']);
    expect(db.markedPerPerson).toEqual([true]);
  });

  it('asks again whoever the agent took out of respuestas, and keeps whoever it left', async () => {
    const { r } = repo({ [NOV]: NOVEDADES });
    const db = store([
      {
        id: 't1',
        agentId: 'a-com',
        name: 'novedades',
        sha: 'old',
        answers: [mine('pantalla-1', 'Jaime Rubio', { writtenBack: true }), mine('pantalla-2', 'Ana', { writtenBack: true })],
      },
    ]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(db.set).toHaveLength(1);
    expect(db.set[0]).toMatchObject({ name: 'novedades', perPerson: true, reopen: [], reopenPerPerson: [{ itemId: 'pantalla-1', byId: 'u-Jaime Rubio' }] });
    expect(db.set[0]!.items.map((i) => i.content)).toEqual([
      { title: 'Pantalla nueva', detail: null, text: null, link: null, tags: [] },
      { title: 'Otra pantalla', detail: null, text: null, link: null, tags: [] },
    ]);
    expect(out.changes).toEqual([]);
    expect(out.notes).toEqual(['comercial/novedades: tray, 2 waiting']);
  });

  it('drops the answers to an item that left the file, saying whose', async () => {
    const { r } = repo({ [NOV]: NOVEDADES });
    const db = store([{ id: 't1', agentId: 'a-com', name: 'novedades', sha: 'old', answers: [mine('se-fue', 'Jaime Rubio'), mine('se-fue', 'Ana', { writtenBack: true })] }]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    // The item's row goes with its answers (on delete cascade): nothing to reopen.
    expect(db.set[0]).toMatchObject({ reopen: [], reopenPerPerson: [] });
    expect(db.set[0]!.items.map((i) => i.itemId)).toEqual(['pantalla-1', 'pantalla-2']);
    expect(out.changes).toEqual([]);
    expect(out.notes).toEqual(["comercial/novedades: Jaime Rubio's answer to se-fue dropped: the item left the file", 'comercial/novedades: tray, 2 waiting']);
  });

  it('never signs for someone with no name, and asks again an answer whose action is gone', async () => {
    const { r, shaOf } = repo({ [NOV]: NOVEDADES });
    const db = store([
      { id: 't1', agentId: 'a-com', name: 'novedades', sha: shaOf(NOV, NOVEDADES), answers: [mine('pantalla-1', null, { byId: 'u-nadie' }), mine('pantalla-1', 'Bea', { action: 'descartar' })] },
    ]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(out.changes).toEqual([]);
    expect(db.set).toHaveLength(1);
    expect(db.set[0]!.reopenPerPerson).toEqual([
      { itemId: 'pantalla-1', byId: 'u-nadie' },
      { itemId: 'pantalla-1', byId: 'u-Bea' },
    ]);
    expect(out.notes).toEqual([
      'comercial/novedades: an answer to pantalla-1 dropped: its person has no name to sign it with',
      "comercial/novedades: Bea's answer to pantalla-1 asked again: the tray no longer has descartar",
      'comercial/novedades: tray, 2 waiting',
    ]);
  });

  it('asks again an item answered once for everyone when the tray starts asking each person', async () => {
    const { r } = repo({ [NOV]: NOVEDADES });
    const db = store([{ id: 't1', agentId: 'a-com', name: 'novedades', sha: 'old', answers: [answer('pantalla-1', { action: 'visto' })] }]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(db.set[0]).toMatchObject({ perPerson: true, reopen: ['pantalla-1'], reopenPerPerson: [] });
    expect(out.changes).toEqual([]);
    expect(out.notes).toEqual(['comercial/novedades: answer to pantalla-1 asked again: the tray now asks each person', 'comercial/novedades: tray, 2 waiting']);
  });

  it('drops each person’s answers when the tray stops asking each person, and the item waits for one answer again', async () => {
    const { r } = repo({ [PATH]: RADAR });
    const db = store([{ id: 't1', agentId: 'a-com', name: 'radar', sha: 'old', answers: [mine('asesmus', 'Jaime Rubio', { action: 'embudo' }), mine('club-norte', 'Ana', { action: 'embudo', writtenBack: true })] }]);
    const out = await projectTrays(db.s, r, 'org-1', 'head0');
    expect(db.set[0]).toMatchObject({
      perPerson: false,
      reopen: [],
      reopenPerPerson: [
        { itemId: 'asesmus', byId: 'u-Jaime Rubio' },
        { itemId: 'club-norte', byId: 'u-Ana' },
      ],
    });
    expect(out.changes).toEqual([]);
    expect(out.notes).toEqual(["comercial/radar: Jaime Rubio's answer to asesmus dropped: the tray no longer asks each person", 'comercial/radar: tray, 2 waiting, 1 skipped']);
  });
});

describe('trayTools', () => {
  const ctx = { orgId: 'org-1', agentId: 'a-com', agentName: 'Comercial', slug: 'comercial', userId: 'u-ana' };
  const deps = (db: ReturnType<typeof store>) => ({ store: db.s, memberName: async () => 'Ana' });
  const NEW = 'titulo: Radar\nacciones: [{ id: embudo, etiqueta: Al embudo }, { id: descartar, etiqueta: Descartar }]\nelementos:\n  - { id: asesmus, titulo: Asesmus }\n';

  const waits = async () => null;

  it('tells a chat agent how to keep its trays', () => {
    expect(trayLines().join('\n')).toContain(`Míralas con ${TRAY_VIEW} y guárdalas con ${TRAY_WRITE}`);
  });

  it('lists the trays, or says there are none, and reads one whole', async () => {
    const db = store();
    expect((await trayTools(deps(db), repo({}).r, ctx, waits).run(TRAY_VIEW, {})).content).toContain('Aún no tienes bandejas');
    const t = trayTools(deps(db), repo({ [PATH]: RADAR }).r, ctx, waits);
    expect((await t.run(TRAY_VIEW, {})).content).toBe('- radar: «Radar», 2 esperan, 1 con respuesta, 1 mal escritos');
    const one = (await t.run(TRAY_VIEW, { nombre: 'radar' })).content;
    expect(one).toContain('# Lo escribe Comercial');
    // What Ghostaff can't show of it, under the file, so the agent fixes it before saving.
    expect(one.endsWith('desde 1):\n- el elemento 4: «roto»: falta titulo')).toBe(true);
  });

  it('commits a good tray signed for whom it works, and projects it at once', async () => {
    const db = store();
    const { r, commits } = repo({});
    const out = await trayTools(deps(db), r, ctx, waits).run(TRAY_WRITE, { nombre: 'radar', yaml: NEW });
    expect(out).toEqual({ content: 'Guardada: «Radar», 1 elemento esperando respuesta. Ya se ve en Decisiones.', isError: false });
    expect(commits).toEqual([{ message: `bandejas: ${PATH} (Comercial (por Ana))`, files: [{ path: PATH, content: NEW }] }]);
    expect(db.set.map((t) => [t.name, t.items.map((i) => i.itemId)])).toEqual([['radar', ['asesmus']]]);
  });

  it('says not to wait for a tray an owner left it to decide, and to wait in any other', async () => {
    const save = async (level: 'asks' | 'veto' | 'alone') => {
      const asked: string[] = [];
      const t = trayTools(deps(store()), repo({}).r, ctx, async (name) => (asked.push(name), level));
      const out = await t.run(TRAY_WRITE, { nombre: 'radar', yaml: NEW });
      expect(asked).toEqual(['radar']);
      return out.content;
    };
    expect(await save('asks')).toBe('Guardada: «Radar», 1 elemento esperando respuesta. Ya se ve en Decisiones.');
    for (const level of ['veto', 'alone'] as const) {
      const said = await save(level);
      expect(said).not.toContain('esperando respuesta');
      expect(said).toContain('hazlo ya');
      expect(said).toContain('Si luego te dan el OK, no lo repitas: ya está hecho.');
    }
  });

  it('saves nothing with an item wrong, an answer the agent wrote, or an answer it would drop', async () => {
    const db = store();
    const { r, commits } = repo({ [PATH]: RADAR });
    const t = trayTools(deps(db), r, ctx, waits);
    const bad = await t.run(TRAY_WRITE, { nombre: 'radar', yaml: `${NEW}  - { id: roto }\n` });
    expect(bad).toEqual({ content: 'No la guardo, el elemento 2: «roto»: falta titulo. Corrígelo y vuelve a guardarla entera.', isError: true });
    const forged = await t.run(TRAY_WRITE, { nombre: 'radar', yaml: `${NEW}  - { id: otro, titulo: O, respuesta: { accion: embudo } }\n` });
    expect(forged.content).toContain('la respuesta la escribe Ghostaff');
    const dropped = await t.run(TRAY_WRITE, { nombre: 'radar', yaml: `${NEW}  - { id: ya-visto, titulo: Ya visto }\n` });
    expect(dropped.content).toContain('«ya-visto» ya tiene respuesta');
    expect(await t.run(TRAY_WRITE, { nombre: 'Radar', yaml: NEW })).toMatchObject({ isError: true });
    const huge = await t.run(TRAY_WRITE, { nombre: 'grande', yaml: `${NEW}  - { id: largo, titulo: '${'x'.repeat(590)}', texto: '${'y'.repeat(590)}' }\n`.repeat(1) + Array.from({ length: 30 }, (_, i) => `  - { id: e${i}, titulo: '${'z'.repeat(500)}' }`).join('\n') });
    expect(huge.content).toContain('demasiado grande');
    expect(commits).toEqual([]);
  });

  it('saves nothing that drops or adds someone’s entry in respuestas, and saves an item taken out whole', async () => {
    const { r, commits } = repo({ [NOV]: NOVEDADES });
    const t = trayTools(deps(store()), r, ctx, waits);
    const head = NOVEDADES.slice(0, NOVEDADES.indexOf('  - id: pantalla-2'));
    const dropped = await t.run(TRAY_WRITE, { nombre: 'novedades', yaml: `${head}  - id: pantalla-2\n    titulo: Otra pantalla\n` });
    expect(dropped).toEqual({
      content: `No la guardo: faltan respuestas que ya estaban, o las has cambiado (en «pantalla-2», la de Ana). Léela otra vez con ${TRAY_VIEW}: deja las respuestas tal cual, o quita el elemento entero cuando hayas hecho lo que piden.`,
      isError: true,
    });
    const forged = await t.run(TRAY_WRITE, { nombre: 'novedades', yaml: `${NOVEDADES}      - { accion: visto, por: Jaime, fecha: '2026-12-09T10:00:00+01:00' }\n` });
    expect(forged).toEqual({ content: 'No la guardo: las respuestas las escribe Ghostaff cuando alguien responde, nunca tú (en «pantalla-2», la de Jaime).', isError: true });
    const turnedOff = await t.run(TRAY_WRITE, { nombre: 'novedades', yaml: NOVEDADES.replace('cada_uno: true\n', '') });
    expect(turnedOff).toEqual({ content: expect.stringContaining('uita esos elementos o deja `cada_uno: true`'), isError: true });
    expect(turnedOff.content).toContain('«pantalla-2»');
    expect(turnedOff.content).not.toContain('faltan respuestas que ya estaban');
    expect(commits).toEqual([]);
    // The same answers, or the answered item gone: saved.
    expect((await t.run(TRAY_WRITE, { nombre: 'novedades', yaml: NOVEDADES })).isError).toBe(false);
    expect((await t.run(TRAY_WRITE, { nombre: 'novedades', yaml: head })).isError).toBe(false);
    expect(commits).toHaveLength(2);
  });

  it('counts, in a cada_uno tray, the items someone answered', async () => {
    const t = trayTools(deps(store()), repo({ [NOV]: NOVEDADES }).r, ctx, waits);
    const out = (await t.run(TRAY_VIEW, {})).content;
    expect(out).toContain('con respuestas de alguien');
    expect(out).not.toContain('0 con respuesta,');
    expect(out).toMatch(/- novedades: «[^»]*», 2 esperan, 1 con respuestas de alguien/);
  });

  it('saves nothing that keeps someone’s entry in respuestas but changes it', async () => {
    const withNote = NOVEDADES.replace("{ accion: visto, por: Ana, fecha: '2026-12-08T10:00:00+01:00' }", "{ accion: comentar, nota: 'Me encanta', por: Ana, fecha: '2026-12-08T10:00:00+01:00' }");
    const { r, commits } = repo({ [NOV]: withNote });
    const t = trayTools(deps(store()), r, ctx, waits);
    for (const changed of [
      withNote.replace('accion: comentar', 'accion: visto'),
      withNote.replace("nota: 'Me encanta', ", ''),
      withNote.replace("fecha: '2026-12-08T10:00:00+01:00'", "fecha: '2026-12-09T10:00:00+01:00'"),
    ]) {
      const out = await t.run(TRAY_WRITE, { nombre: 'novedades', yaml: changed });
      expect(out).toEqual({ content: expect.stringContaining('faltan respuestas que ya estaban, o las has cambiado (en «pantalla-2», la de Ana)'), isError: true });
    }
    expect(commits).toEqual([]);
    // Written another way, the same entry: saved.
    const same = withNote.replace("{ accion: comentar, nota: 'Me encanta', por: Ana, fecha: '2026-12-08T10:00:00+01:00' }", "{ por: Ana, accion: comentar, fecha: '2026-12-08T10:00:00+01:00', nota: Me encanta }");
    expect((await t.run(TRAY_WRITE, { nombre: 'novedades', yaml: same })).isError).toBe(false);
  });

  it('tells the agent not to touch respuestas either', () => {
    const write = trayTools(deps(store()), repo({}).r, ctx, waits).specs.find((s) => s.name === TRAY_WRITE)!;
    expect(write.description).toContain('`respuestas`');
  });
});
