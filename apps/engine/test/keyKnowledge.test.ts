import { KEY_ITEMS_MAX, KEY_KNOWLEDGE_PATH, parseKeyKnowledge } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import { KEYS_TOOL, keyKnowledgeTools } from '../src/keyKnowledge';
import { type MemoryDeps, memoryTools } from '../src/memory';
import { fakeRepo, fakeStore } from './fakeMemory';

const ORG = '10000000-0000-0000-0000-000000000001';
const HELD = new Set(['memoria/empresa/clientes.md', 'ventas/clientes.csv']);
// 23:30 UTC on the 17th is already the 18th in Madrid.
const NOW = new Date('2026-12-17T23:30:00Z');

function setup(opts: { readerFails?: boolean; holdsAll?: boolean } = {}) {
  const store = fakeStore();
  const r = fakeRepo();
  const asked: string[][] = [];
  const reader = {
    async existing(orgId: string, paths: string[]) {
      expect(orgId).toBe(ORG);
      asked.push(paths);
      if (opts.readerFails) throw new Error('db down');
      return paths.filter((p) => opts.holdsAll || HELD.has(p));
    },
  };
  const t = keyKnowledgeTools({ store, now: () => NOW }, r.repo, reader, { orgId: ORG, agentName: 'Dirección' });
  return { t, store, r, asked };
}

const list = {
  claves: [
    { titulo: 'Cómo facturáis', por_que: 'Sin saberlo, Finanzas no puede cuadrar el mes.', sabe: false },
    { titulo: 'Quiénes son los clientes', por_que: 'Casi todo va a ellos.', sabe: true, archivos: ['/memoria/empresa/clientes.md', 'ventas/clientes.csv'] },
  ],
  cambio: 'Añadí «Cómo facturáis» al ver facturas en el correo.',
};

describe('the main agent keeps what the team should know (agent-memory.md decision 18)', () => {
  it('commits the whole list in the shape the app reads, with the day in Madrid, and puts it in the copy', async () => {
    const { t, store, r, asked } = setup();
    const out = await t.run(KEYS_TOOL, list);
    expect(out).toEqual({ content: 'Guardada la lista: sabe 1 de 2 cosas clave.', isError: false });
    expect(asked).toEqual([['memoria/empresa/clientes.md', 'ventas/clientes.csv']]);
    const committed = r.state.files[KEY_KNOWLEDGE_PATH]!;
    expect(r.state.commits.at(-1)?.message).toBe('memoria: lo que hay que saber (Dirección)');
    expect(parseKeyKnowledge(committed)).toEqual({
      reviewedOn: '2026-12-18',
      lastChange: 'Añadí «Cómo facturáis» al ver facturas en el correo.',
      items: [
        { title: 'Cómo facturáis', reason: 'Sin saberlo, Finanzas no puede cuadrar el mes.', known: false, files: [] },
        { title: 'Quiénes son los clientes', reason: 'Casi todo va a ellos.', known: true, files: ['memoria/empresa/clientes.md', 'ventas/clientes.csv'] },
      ],
    });
    expect(store.rows.get('lo-que-hay-que-saber.md')?.content).toBe(committed);
    expect(store.rows.get('lo-que-hay-que-saber.md')?.updatedBy).toBe('Dirección');
    expect(t.writes(KEYS_TOOL, list)).toBe(false);
  });

  it('refuses files the record does not hold, writing nothing', async () => {
    const { t, r } = setup();
    const out = await t.run(KEYS_TOOL, { ...list, claves: [{ titulo: 'Precios', por_que: 'x', sabe: true, archivos: ['inventado.md'] }] });
    expect(out).toEqual({ isError: true, content: expect.stringContaining('inventado.md') });
    expect(r.state.commits).toHaveLength(0);
  });

  it('refuses a known thing without files, a repeated title, too many things, no change and wrong shapes', async () => {
    const { t, r } = setup();
    const bad: unknown[] = [
      { ...list, claves: [{ titulo: 'Precios', por_que: 'x', sabe: true }] },
      { ...list, claves: [list.claves[0], { ...list.claves[0], titulo: 'cómo FACTURÁIS' }] },
      { ...list, claves: Array.from({ length: KEY_ITEMS_MAX + 1 }, (_, i) => ({ titulo: `c${i}`, por_que: 'x', sabe: false })) },
      { ...list, cambio: '  ' },
      { ...list, claves: [] },
      { ...list, claves: [{ titulo: 'x', por_que: 'y', sabe: 'sí' }] },
      { ...list, claves: [{ titulo: 'x', por_que: '', sabe: false }] },
      { ...list, claves: [{ titulo: 'x', por_que: 'y', sabe: true, archivos: ['../fuera.md'] }] },
      'texto',
    ];
    for (const input of bad) expect((await t.run(KEYS_TOOL, input)).isError, JSON.stringify(input)).toBe(true);
    expect(r.state.commits).toHaveLength(0);
  });

  it('drops files given with a thing still missing, and asks the copy nothing then', async () => {
    const { t, r, asked } = setup();
    await t.run(KEYS_TOOL, { ...list, claves: [{ titulo: 'Precios', por_que: 'x', sabe: false, archivos: ['inventado.md'] }] });
    expect(asked).toEqual([]);
    expect(parseKeyKnowledge(r.state.files[KEY_KNOWLEDGE_PATH]!).items[0]?.files).toEqual([]);
  });

  it('refuses a list longer than a memory file may be, saying so', async () => {
    const { t, r } = setup({ holdsAll: true });
    const long = 'x'.repeat(200);
    const claves = Array.from({ length: KEY_ITEMS_MAX }, (_, i) => ({ titulo: `${i} ${long}`, por_que: long, sabe: true, archivos: [1, 2, 3, 4, 5].map((n) => `carpeta/${long}-${n}.md`) }));
    expect(await t.run(KEYS_TOOL, { ...list, claves })).toEqual({ isError: true, content: expect.stringContaining('acorta los motivos') });
    expect(r.state.commits).toHaveLength(0);
  });

  it('says it could not save when the copy cannot be read', async () => {
    const { t, r } = setup({ readerFails: true });
    expect(await t.run(KEYS_TOOL, list)).toEqual({ isError: true, content: expect.stringContaining('No he podido guardar') });
    expect(r.state.commits).toHaveLength(0);
  });

  it('is the only way to change the list: the memory tools refuse it', async () => {
    const store = fakeStore();
    const r = fakeRepo();
    const deps: MemoryDeps = { store, repoFor: async () => r.repo, memberName: async () => 'Ana' };
    const m = memoryTools(deps, r.repo, { orgId: ORG, agentName: 'Dirección', canWrite: true, userId: null });
    expect(await m.run('memory_create', { path: 'lo-que-hay-que-saber.md', content: '# x' })).toEqual({ isError: true, content: expect.stringContaining(KEYS_TOOL) });
    expect(await m.run('memory_str_replace', { path: 'lo-que-hay-que-saber.md', old_str: 'a', new_str: 'b' })).toEqual({ isError: true, content: expect.stringContaining(KEYS_TOOL) });
    expect((await m.run('memory_create', { path: 'otra.md', content: '# x' })).isError).toBe(false);
  });
});
