import { describe, expect, it } from 'vitest';
import { COLLECTION_LIMITS, type CollectionItem, filterValues, passesFilters } from '../src/collections';
import { collectionGuide, collectionNameOf, readCollection, writeCollectionMove, writeCollectionMoves } from '../src/record/collections';

// An agent's collection (docs/plans/ongoing/sede-and-trays.md, «A collection»).

const FILE = `# Written by the agent; \`movido\` by Ghostaff when a person moves an item.
titulo: Organizadores
explica: Quien organiza torneos, por fase.
fases:                        # 2 to 8, in order
  - { id: identificado, nombre: Identificado, explica: Sabemos que organiza }
  - { id: contactado, nombre: Contactado }
  - { id: activo, nombre: Activo, explica: 2 o más jugados en 60 días }
filtros: [provincia, recurrencia]
elementos:
  - id: club-amantes-del-mus  # stable across runs
    titulo: Club Amantes del Mus
    fase: activo
    detalle: Madrid
    etiquetas: [Excel, Vino solo]
    cifra: 90 jugados · 1 en marcha
    enlace: https://example.com/club
    datos: { provincia: Madrid, recurrencia: recurrente, torneos: 12 }
    movido:
      desde: contactado
      por: Jaime Rubio
      fecha: 2026-12-09T18:05:00+01:00
  - { id: pena-norte, titulo: Peña Norte, fase: identificado, datos: { provincia: Bizkaia } }
`;

describe('readCollection', () => {
  it('reads the collection, its stages, filters and items into the app’s words', () => {
    const c = readCollection(FILE);
    expect(c.title).toBe('Organizadores');
    expect(c.explanation).toBe('Quien organiza torneos, por fase.');
    expect(c.stages).toEqual([
      { id: 'identificado', name: 'Identificado', explanation: 'Sabemos que organiza' },
      { id: 'contactado', name: 'Contactado', explanation: null },
      { id: 'activo', name: 'Activo', explanation: '2 o más jugados en 60 días' },
    ]);
    expect(c.filters).toEqual(['provincia', 'recurrencia']);
    expect(c.items).toEqual([
      {
        id: 'club-amantes-del-mus',
        stage: 'activo',
        title: 'Club Amantes del Mus',
        detail: 'Madrid',
        tags: ['Excel', 'Vino solo'],
        figure: '90 jugados · 1 en marcha',
        link: 'https://example.com/club',
        data: { provincia: 'Madrid', recurrencia: 'recurrente', torneos: '12' },
        moved: { from: 'contactado', by: 'Jaime Rubio', at: '2026-12-09T18:05:00+01:00' },
      },
      { id: 'pena-norte', stage: 'identificado', title: 'Peña Norte', detail: null, tags: [], figure: null, link: null, data: { provincia: 'Bizkaia' }, moved: null },
    ]);
    expect(c.skipped).toEqual([]);
  });

  it('skips and names an item in a stage the file doesn’t declare, a repeated id, a missing title', () => {
    const c = readCollection(`titulo: O
fases: [{ id: a, nombre: A }, { id: b, nombre: B }]
elementos:
  - { id: uno, titulo: Uno, fase: a }
  - { id: dos, titulo: Dos, fase: perdido }
  - { id: uno, titulo: Otra vez, fase: b }
  - { id: tres, fase: a }
  - { id: cuatro, titulo: Cuatro }
  - { id: 5, titulo: Cinco, fase: a }
`);
    expect(c.items.map((i) => i.id)).toEqual(['uno']);
    expect(c.skipped).toEqual([
      { index: 1, reason: '«dos»: fase «perdido» no es una de las fases' },
      { index: 2, reason: '«uno»: id repetido' },
      { index: 3, reason: '«tres»: falta titulo' },
      { index: 4, reason: '«cuatro»: falta fase' },
      { index: 5, reason: 'id debe ser texto: si es solo números, escríbelo entre comillas' },
    ]);
  });

  it('refuses a file it can’t show at all, saying why', () => {
    expect(() => readCollection('titulo: O\nfases: [{ id: a, nombre: A }]\n')).toThrow('fases debe ser una lista de 2 a 8');
    expect(() => readCollection('titulo: O\nfases: [{ id: a, nombre: A }, { id: a, nombre: B }]\n')).toThrow('fases tiene ids repetidos');
    expect(() => readCollection('fases: [{ id: a, nombre: A }, { id: b, nombre: B }]\n')).toThrow('falta titulo');
    expect(() => readCollection('titulo: O\nfases: [{ id: a, nombre: A }, { id: b, nombre: B }]\nfiltros: [la provincia]\n')).toThrow(/filtros\[0\]/);
    expect(() => readCollection('titulo: [\n')).toThrow(/no es YAML válido/);
    expect(() => readCollection(`titulo: O\n#${'x'.repeat(COLLECTION_LIMITS.fileBytes)}\n`)).toThrow('el fichero pasa de 600 KB');
  });

  it('shows at most the limit of items, naming the rest', () => {
    const items = Array.from({ length: COLLECTION_LIMITS.items + 1 }, (_, i) => `  - { id: e${i}, titulo: E, fase: a }`).join('\n');
    const c = readCollection(`titulo: O\nfases: [{ id: a, nombre: A }, { id: b, nombre: B }]\nelementos:\n${items}\n`);
    expect(c.items).toHaveLength(COLLECTION_LIMITS.items);
    expect(c.skipped).toEqual([{ index: COLLECTION_LIMITS.items, reason: `«e${COLLECTION_LIMITS.items}»: pasa de 1000 elementos` }]);
  });

  it('ignores a `movido` that isn’t Ghostaff’s shape', () => {
    const c = readCollection('titulo: O\nfases: [{ id: a, nombre: A }, { id: b, nombre: B }]\nelementos:\n  - { id: x, titulo: X, fase: a, movido: ayer }\n');
    expect(c.items[0]!.moved).toBeNull();
  });
});

describe('writeCollectionMove', () => {
  const move = { fase: 'contactado', desde: 'identificado', por: 'Ana', fecha: '2026-12-09T19:00:00+01:00' };

  it('writes the new stage and `movido`, keeping the agent’s comments and order', () => {
    const out = writeCollectionMove(FILE, 'pena-norte', move);
    expect(out).toContain('# Written by the agent');
    expect(out).toContain('# stable across runs');
    const c = readCollection(out);
    expect(c.items.map((i) => [i.id, i.stage])).toEqual([
      ['club-amantes-del-mus', 'activo'],
      ['pena-norte', 'contactado'],
    ]);
    expect(c.items[1]!.moved).toEqual({ from: 'identificado', by: 'Ana', at: '2026-12-09T19:00:00+01:00' });
    expect(out).toMatch(/- id: pena-norte\n {4}titulo: Peña Norte\n {4}fase: contactado\n/);
  });

  it('replaces an earlier `movido`', () => {
    const out = writeCollectionMove(FILE, 'club-amantes-del-mus', { ...move, fase: 'identificado', desde: 'activo' });
    expect(readCollection(out).items[0]!.moved).toEqual({ from: 'activo', by: 'Ana', at: '2026-12-09T19:00:00+01:00' });
  });

  it('writes several at once, refusing one without the rest, into the item the reader showed', () => {
    const raw = `titulo: O
fases: [{ id: a, nombre: A }, { id: b, nombre: B }]
elementos:
  - { id: uno, titulo: Roto }
  - { id: uno, titulo: Uno, fase: a }
  - { id: dos, titulo: Dos, fase: a }
`;
    const out = writeCollectionMoves(raw, [
      { id: 'uno', fase: 'b', desde: 'a', por: 'Ana', fecha: 'f' },
      { id: 'nadie', fase: 'b', desde: 'a', por: 'Ana', fecha: 'f' },
      { id: 'dos', fase: 'b', desde: 'a', por: 'Ana', fecha: 'f' },
    ]);
    expect(out.written).toEqual(['uno', 'dos']);
    expect(out.refused).toEqual([{ id: 'nadie', reason: '«nadie» ya no está en la colección' }]);
    expect(out.content).toContain('  - { id: uno, titulo: Roto }\n');
    expect(readCollection(out.content).items.map((i) => [i.id, i.stage])).toEqual([
      ['uno', 'b'],
      ['dos', 'b'],
    ]);
  });

  it('refuses when the record moved on: the item gone, elsewhere, or the stage gone', () => {
    expect(() => writeCollectionMove(FILE, 'nadie', move)).toThrow('«nadie» ya no está en la colección');
    expect(() => writeCollectionMove(FILE, 'pena-norte', { ...move, desde: 'contactado', fase: 'activo' })).toThrow('«pena-norte» ya no está en «contactado» sino en «identificado»');
    expect(() => writeCollectionMove(FILE, 'pena-norte', { ...move, fase: 'cerrado' })).toThrow('«cerrado» no es una de las fases de la colección');
  });
});

describe('the rest', () => {
  it('names a collection from its file, and tells the agent where they are', () => {
    expect(collectionNameOf('organizadores.yaml')).toBe('organizadores');
    expect(collectionNameOf('Notas.md')).toBeNull();
    expect(collectionGuide('comercial')).toContain('`agentes/comercial/colecciones/<nombre>.yaml`');
    expect(collectionGuide('comercial')).toContain('nunca escribas tú `movido`');
  });

  it('lists a filter’s values and filters by them', () => {
    const item = (id: string, data: Record<string, string>) =>
      ({ id, itemId: id, stage: 'a', move: null, content: { title: id, detail: null, tags: [], figure: null, link: null, data, moved: null } }) as CollectionItem;
    const items = [item('a', { provincia: 'Madrid' }), item('b', { provincia: 'Álava' }), item('c', { provincia: 'Madrid', recurrencia: 'sí' }), item('d', {})];
    expect(filterValues(items, 'provincia')).toEqual(['Álava', 'Madrid']);
    expect(items.filter((i) => passesFilters(i, { provincia: 'Madrid' })).map((i) => i.id)).toEqual(['a', 'c']);
    expect(items.filter((i) => passesFilters(i, {})).length).toBe(4);
  });
});
