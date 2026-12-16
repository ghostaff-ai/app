import { describe, expect, it } from 'vitest';
import { memoryPath, memoryTitle } from '@ghostaff/shared';
import { COMPANY_MEMORY_BUDGET, companyMemoryLines, gitBlobSha, type MemoryDeps, type MemoryPlace, memoryTools, OWN_MEMORY_BUDGET, OWN_MEMORY_FILES, ownMemoryLines, readOwnMemory, runMemoryLines } from '../src/memory';
import { memoryGuide } from '../src/runner';
import { fakeRepo, fakeStore, row } from './fakeMemory';

const ORG = '10000000-0000-0000-0000-000000000001';
const ANA = '00000000-0000-0000-0000-00000000000a';
const FINANZAS = '30000000-0000-0000-0000-000000000001';
const LEGAL = '30000000-0000-0000-0000-000000000002';
const own: MemoryPlace = { agentId: FINANZAS, slug: 'finanzas' };

function tools(opts: { canWrite: boolean; store?: ReturnType<typeof fakeStore>; repo?: ReturnType<typeof fakeRepo>; own?: MemoryPlace }) {
  const store = opts.store ?? fakeStore();
  const r = opts.repo ?? fakeRepo();
  const deps: MemoryDeps = { store, repoFor: async () => r.repo, memberName: async () => 'Ana' };
  const ctx = { orgId: ORG, agentName: opts.canWrite ? 'Secretaría' : 'Finanzas', canWrite: opts.canWrite, userId: ANA, own: opts.own ?? null };
  return { t: memoryTools(deps, r.repo, ctx), store, r };
}

describe('memory paths (packages/shared/src/memory.ts)', () => {
  it('keeps a file inside the store, whichever way it is written', () => {
    expect(memoryPath('proveedores/gestoria.md')).toBe('proveedores/gestoria.md');
    expect(memoryPath('/memoria/proveedores/gestoria.md')).toBe('proveedores/gestoria.md');
    expect(memoryPath('memoria/empresa/a.md')).toBe('a.md');
    for (const bad of ['../fuera.md', 'a/../../b.md', '.git/config.md', 'a/.oculto.md', 'notas.txt', '', 'a//b.md']) expect(memoryPath(bad), bad).toBeNull();
  });

  it('names a file for a person', () => {
    expect(memoryTitle('facturas/2026-10-acme.md')).toBe('Facturas › 2026 10 acme');
  });
});

describe('memoryTools', () => {
  it('reads for every agent and writes only for Secretaría', async () => {
    const reader = tools({ canWrite: false }).t;
    expect(reader.specs.map((s) => s.name)).toEqual(['memory_view', 'memory_search']);
    const refused = await reader.run('memory_create', { path: 'a.md', content: 'x' });
    expect(refused).toEqual({ content: expect.stringContaining('Solo Dirección'), isError: true });
    const keeper = tools({ canWrite: true }).t;
    expect(keeper.specs.map((s) => s.name)).toEqual(['memory_view', 'memory_search', 'memory_create', 'memory_str_replace']);
    // No approval card: nothing outside Ghostaff changes.
    expect(keeper.writes('memory_create', {})).toBe(false);
  });

  it('lists a folder and reads a file, with its link', async () => {
    const store = fakeStore([row('proveedores/gestoria.md', 'Gestoría López\n', 'Secretaría (por Ana)'), row('proveedores/luz.md', 'Iberdrola\n'), row('clientes/acme.md', 'Acme\n')]);
    const { t } = tools({ canWrite: false, store });
    const root = await t.run('memory_view', {});
    expect(root.content).toContain('- clientes/ (1)');
    expect(root.content).toContain('- proveedores/ (2)');
    const file = await t.run('memory_view', { path: '/memoria/proveedores/gestoria.md' });
    expect(file.content).toContain('enlace: /memoria/proveedores/gestoria.md');
    expect(file.content).toContain('por Secretaría (por Ana)');
    expect(file.content).toContain('Gestoría López');
    expect((await t.run('memory_view', { path: '../secreto' })).isError).toBe(true);
  });

  it('searches with every word and shows the matching lines', async () => {
    const store = fakeStore([row('facturas/2026-10-acme.md', '# Acme\nFactura de octubre: 1.200 €\nPagada el 5\n'), row('clientes/acme.md', 'Acme, cliente\n')]);
    const { t } = tools({ canWrite: false, store });
    const out = await t.run('memory_search', { query: '¿factura octubre?' });
    expect(out.content).toContain('facturas/2026-10-acme.md');
    expect(out.content).toContain('> Factura de octubre: 1.200 €');
    expect(out.content).not.toContain('clientes/acme.md');
    expect((await t.run('memory_search', { query: 'x' })).isError).toBe(true);
  });

  it('files a new note as one commit signed by who asked, then its file in the copy', async () => {
    const { t, store, r } = tools({ canWrite: true });
    const out = await t.run('memory_create', { path: 'proveedores/gestoria.md', content: 'Gestoría López. Nos lo dijo Ana el 26 nov.' });
    expect(out).toEqual({ content: expect.stringContaining('[proveedores/gestoria.md](/memoria/proveedores/gestoria.md)'), isError: false });
    expect(r.state.commits).toHaveLength(1);
    expect(r.state.commits[0]!.message).toBe('memoria: nuevo proveedores/gestoria.md (Secretaría (por Ana))');
    expect(r.state.files['memoria/empresa/proveedores/gestoria.md']).toBe('Gestoría López. Nos lo dijo Ana el 26 nov.\n');
    const saved = store.rows.get('proveedores/gestoria.md');
    expect(saved?.sha).toBe(gitBlobSha('Gestoría López. Nos lo dijo Ana el 26 nov.\n'));
    expect(saved?.updatedBy).toBe('Secretaría (por Ana)');
    // A second create of the same topic is sent to str_replace.
    const again = await t.run('memory_create', { path: 'proveedores/gestoria.md', content: 'otra' });
    expect(again).toEqual({ content: expect.stringContaining('ya existe'), isError: true });
  });

  it('replaces text that appears once, on the record’s own copy, and tries again when the record moved', async () => {
    const r = fakeRepo({ 'memoria/empresa/clientes/acme.md': 'Acme\nContacto: Luis\n' });
    r.state.moveOnce = true;
    const { t } = tools({ canWrite: true, repo: r });
    const out = await t.run('memory_str_replace', { path: 'clientes/acme.md', old_str: 'Contacto: Luis\n', new_str: 'Contacto: Luis\nPaga a 30 días\n' });
    expect(out.isError).toBe(false);
    expect(r.state.files['memoria/empresa/clientes/acme.md']).toBe('Acme\nContacto: Luis\nPaga a 30 días\n');
    expect((await t.run('memory_str_replace', { path: 'clientes/acme.md', old_str: 'no está', new_str: 'x' })).content).toContain('no está en');
    expect((await t.run('memory_str_replace', { path: 'clientes/nadie.md', old_str: 'a', new_str: 'b' })).content).toContain('créalo con memory_create');
  });

  it('refuses a path outside the store, a file too long and a full store', async () => {
    const { t } = tools({ canWrite: true });
    expect((await t.run('memory_create', { path: '../AGENTS.md', content: 'x' })).isError).toBe(true);
    expect((await t.run('memory_create', { path: 'a.md', content: 'x'.repeat(10241) })).content).toContain('máximo');
    const full = fakeStore(Array.from({ length: 1000 }, (_, i) => row(`n/${i}.md`, `${i}\n`)));
    expect((await tools({ canWrite: true, store: full }).t.run('memory_create', { path: 'otro.md', content: 'x' })).content).toContain('1000 ficheros');
  });

  it('says it could not save when the record fails, and never that it saved', async () => {
    const r = fakeRepo();
    r.repo.head = async () => {
      throw new Error('Forgejo 502');
    };
    const out = await tools({ canWrite: true, repo: r }).t.run('memory_create', { path: 'a.md', content: 'x' });
    expect(out).toEqual({ content: expect.stringContaining('No he podido'), isError: true });
  });
});

describe("each agent's own memory (agent-context.md PR 2)", () => {
  it('lets every agent write its own store, as one commit signed by who asked', async () => {
    const { t, store, r } = tools({ canWrite: false, own });
    expect(t.specs.map((s) => s.name)).toEqual(['memory_view', 'memory_search', 'memory_create', 'memory_str_replace']);
    const out = await t.run('memory_create', { store: 'propia', path: 'como-trabajo.md', content: 'Ana quiere el informe en tres líneas.' });
    expect(out).toEqual({ content: expect.stringContaining(`[como-trabajo.md](/agente/${FINANZAS}/memoria/como-trabajo.md)`), isError: false });
    expect(out.content).toContain('tu memoria');
    expect(r.state.commits[0]!.message).toBe('memoria: nuevo agentes/finanzas/como-trabajo.md (Finanzas (por Ana))');
    expect(r.state.files['memoria/agentes/finanzas/como-trabajo.md']).toBe('Ana quiere el informe en tres líneas.\n');
    expect(store.place(own).get('como-trabajo.md')?.updatedBy).toBe('Finanzas (por Ana)');
    expect(store.rows.size).toBe(0);
    // Its own store is where an agent that isn't Secretaría writes, said or not.
    expect((await t.run('memory_create', { path: 'otro.md', content: 'x' })).isError).toBe(false);
    expect(r.state.files['memoria/agentes/finanzas/otro.md']).toBe('x\n');
  });

  it('still keeps Empresa for Secretaría', async () => {
    const reader = tools({ canWrite: false, own });
    expect(await reader.t.run('memory_create', { store: 'empresa', path: 'a.md', content: 'x' })).toEqual({ content: expect.stringContaining('Solo Dirección'), isError: true });
    const keeper = tools({ canWrite: true, own: { agentId: 'secretaria-id', slug: 'secretaria' } });
    await keeper.t.run('memory_create', { path: 'a.md', content: 'x' });
    await keeper.t.run('memory_create', { store: 'propia', path: 'b.md', content: 'y' });
    expect(Object.keys(keeper.r.state.files).sort()).toEqual(['memoria/agentes/secretaria/b.md', 'memoria/empresa/a.md']);
  });

  it('reads and searches its own store when asked to, and Empresa otherwise', async () => {
    const store = fakeStore([row('clientes/acme.md', 'Acme\n')], { [FINANZAS]: [row('como-trabajo.md', 'Informe en tres líneas\n')] });
    const { t } = tools({ canWrite: false, own, store });
    expect((await t.run('memory_view', {})).content).toContain('clientes/');
    const mine = await t.run('memory_view', { store: 'propia' });
    expect(mine.content).toContain('Tu memoria');
    expect(mine.content).toContain('como-trabajo.md');
    const file = await t.run('memory_view', { store: 'propia', path: 'memoria/agentes/finanzas/como-trabajo.md' });
    expect(file.content).toContain(`/agente/${FINANZAS}/memoria/como-trabajo.md`);
    expect((await t.run('memory_search', { store: 'propia', query: 'informe' })).content).toContain('como-trabajo.md');
    expect((await t.run('memory_search', { query: 'informe' })).content).toContain('Nada');
  });

  it('has no own store without a slug', async () => {
    const { t } = tools({ canWrite: false });
    expect(t.specs.map((s) => s.name)).toEqual(['memory_view', 'memory_search']);
    expect((await t.run('memory_view', { store: 'propia' })).isError).toBe(true);
  });

  it('is in the prompt whole while it fits, and as an index past the budget', () => {
    const files = [row('a.md', 'Primera línea de a\nmás\n'), row('b.md', 'Primera de b\n')];
    const whole = ownMemoryLines(own, files, false).join('\n');
    expect(whole).toContain('memoria/agentes/finanzas/');
    expect(whole).toContain('<fichero ruta="a.md">\nPrimera línea de a\nmás\n</fichero>');
    expect(whole).toContain('<fichero ruta="b.md">');
    const big = [row('grande.md', 'x'.repeat(OWN_MEMORY_BUDGET)), row('b.md', 'Primera de b\nsegunda\n')];
    const index = ownMemoryLines(own, big, true).join('\n');
    expect(index).toContain('<fichero ruta="grande.md">');
    expect(index).toContain('- b.md: Primera de b');
    expect(index).not.toContain('segunda');
    expect(index).toContain('memory_view');
    expect(ownMemoryLines(own, [], false).join('\n')).toContain('vacía');
    expect(ownMemoryLines(own, null, false).join('\n')).toContain('No has podido leer');
  });

  it('puts its lessons first and whole, however full the rest is and however old they are', async () => {
    const lessons = `${Array.from({ length: 30 }, (_, i) => `- Lección ${i} ${'x'.repeat(180)}. (Ana, 3 dic 2026)`).join('\n')}\n`;
    const big = [row('grande.md', 'x'.repeat(OWN_MEMORY_BUDGET)), row('lecciones.md', lessons)];
    const run = runMemoryLines({ files: [], more: false }, { place: own, files: big, more: false }, 'Dirección');
    for (const lines of [ownMemoryLines(own, big, false), run]) {
      const text = lines.join('\n');
      expect(text).toContain(`<lecciones>\n${lessons}</lecciones>`);
      expect(text.indexOf('<lecciones>')).toBeLessThan(text.indexOf('grande.md'));
      expect(text).toContain(`${'x'.repeat(OWN_MEMORY_BUDGET)}\n</fichero>`);
      expect(text).toContain('gana la lección');
    }
    expect(ownMemoryLines(own, [row('lecciones.md', '\n')], false).join('\n')).toContain('vacía');
    const only = ownMemoryLines(own, [row('lecciones.md', '- Una.\n')], false).join('\n');
    expect(only).toContain('- Una.');
    expect(only).not.toContain('Son tus notas');

    const many = Array.from({ length: OWN_MEMORY_FILES + 1 }, (_, i) => row(`n/${i}.md`, 'x'));
    const old = { ...row('lecciones.md', '- Una.\n'), updatedAt: '2025-01-01T00:00:00Z' };
    const got = await readOwnMemory(fakeStore([], { [FINANZAS]: [...many, old] }), ORG, own);
    expect(got.more).toBe(true);
    expect(got.files.map((f) => f.path)).toContain('lecciones.md');
    expect(await readOwnMemory(fakeStore(), ORG, own)).toEqual({ files: [], more: false });
  });

  it('tells a run to leave its lessons alone, as the record’s hook makes it', () => {
    expect(memoryGuide({ slug: 'finanzas', isMain: false })).toContain('No toques `memoria/agentes/finanzas/lecciones.md`');
  });

  it('lets an agent take a lesson out, and never add or reword one', async () => {
    const path = 'memoria/agentes/finanzas/lecciones.md';
    const r = fakeRepo({ [path]: '- Una. (Ana, 3 dic 2026)\n- Dos. (Beto, 4 dic 2026)\n' });
    const { t, store } = tools({ canWrite: true, own, repo: r });
    const edit = (old_str: string, new_str: string) => t.run('memory_str_replace', { store: 'propia', path: 'lecciones.md', old_str, new_str });
    const refused = { content: expect.stringContaining('solo puedes quitar líneas enteras'), isError: true };
    expect(await t.run('memory_create', { store: 'propia', path: 'lecciones.md', content: '- Mía' })).toEqual(refused);
    expect(await edit('- Dos.', '- Tres.\n- Dos.')).toEqual(refused);
    expect(await edit('Una.', 'Otra.')).toEqual(refused);
    expect(await edit('- Una. (Ana, 3 dic 2026)\n', '- Mía. (Ana, 3 dic 2026)\n')).toEqual(refused);
    expect(await edit('. (Ana, 3 dic 2026)\n- Dos', '')).toEqual(refused);
    expect(r.state.commits).toEqual([]);
    expect((await edit('- Una. (Ana, 3 dic 2026)\n', '')).isError).toBe(false);
    expect(r.state.files[path]).toBe('- Dos. (Beto, 4 dic 2026)\n');
    // The last one out leaves no empty file, in the record or in its copy.
    expect((await edit('- Dos. (Beto, 4 dic 2026)\n', '')).isError).toBe(false);
    expect(r.state.files[path]).toBeUndefined();
    expect(store.place(own).has('lecciones.md')).toBe(false);
    // The company's memory has no such file: there it is one like any other.
    expect((await t.run('memory_create', { path: 'lecciones.md', content: 'x' })).isError).toBe(false);
  });

  it("puts the organisation's memory in the prompt whole while it fits, then as an index", () => {
    const files = [row('clientes/casa-pepa.md', 'Casa Pepa paga a 30 días\n'), row('horario.md', 'De martes a domingo, de 7 a 14\n')];
    const whole = companyMemoryLines(files, false).join('\n');
    expect(whole).toContain('La memoria de la empresa (memoria/empresa/');
    expect(whole).toContain('<fichero ruta="clientes/casa-pepa.md">\nCasa Pepa paga a 30 días\n</fichero>');
    expect(whole).toContain('<fichero ruta="horario.md">');
    const big = [row('grande.md', 'x'.repeat(COMPANY_MEMORY_BUDGET)), row('horario.md', 'De martes a domingo\nde 7 a 14\n')];
    const index = companyMemoryLines(big, true).join('\n');
    expect(index).toContain('<fichero ruta="grande.md">');
    expect(index).toContain('- horario.md: De martes a domingo');
    expect(index).not.toContain('de 7 a 14');
    expect(index).toContain('memory_search');
    expect(companyMemoryLines([], false).join('\n')).toContain('vacía');
    expect(companyMemoryLines(null, false).join('\n')).toContain('No has podido leer la memoria de la empresa');
  });
});
