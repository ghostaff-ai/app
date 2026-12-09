import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { readDecision, readDecisionBlocks, writeDecision } from '../src/record';
import { drawableBlocks } from '../src/blocks';
import { decisionFromRow } from '../src/services';

// What an agent draws on a decision (empresa-equipo-decision.md, decision 10), read tolerantly.
const blocks = (y: string) => readDecisionBlocks(parse(y));

describe('readDecisionBlocks', () => {
  it('reads bars, with the one marked', () => {
    const { blocks: b, skipped } = blocks(`
- tipo: barras
  titulo: El barrio
  unidad: €
  barras:
    - { etiqueta: Horno Real, valor: 4.6 }
    - { etiqueta: Tú, valor: 4.2, marcada: true }
`);
    expect(skipped).toEqual([]);
    expect(b).toEqual([{ kind: 'bars', title: 'El barrio', unit: '€', bars: [{ label: 'Horno Real', value: 4.6, marked: false }, { label: 'Tú', value: 4.2, marked: true }] }]);
  });

  it('reads a table, numbers and empty cells as text', () => {
    const { blocks: b } = blocks(`
- tipo: tabla
  titulo: Proveedores
  columnas: [Proveedor, Saco, Entrega]
  filas:
    - [Harinas Sol, 26.5, 2 días]
    - [Molino Viejo, 24, null]
`);
    expect(b).toEqual([{ kind: 'table', title: 'Proveedores', header: ['Proveedor', 'Saco', 'Entrega'], rows: [['Harinas Sol', '26,5', '2 días'], ['Molino Viejo', '24', '']] }]);
  });

  it('reads every kind of the catalogue, cohorts too', () => {
    const { blocks: b, skipped } = blocks(`
- tipo: cohortes
  titulo: Siguen jugando
  filas: [{ cohorte: oct, valores: [100, 40] }]
`);
    expect(skipped).toEqual([]);
    expect(b.map((x) => x.kind)).toEqual(['cohorts']);
  });

  it('reads the photo’s kinds', () => {
    const { blocks: b } = blocks(`
- { tipo: cifra, titulo: Clics al mes, valor: 320 }
- { tipo: serie, titulo: Harina por saco, unidad: €, puntos: [[sep, 22], [dic, 26]] }
`);
    expect(b.map((x) => x.kind)).toEqual(['figure', 'series']);
  });

  it('skips, naming why, an unknown kind or a bad block, and keeps the rest', () => {
    const { blocks: b, skipped } = blocks(`
- { tipo: embudo, titulo: Ventas }
- tipo: barras
  titulo: Una sola
  barras: [{ etiqueta: A, valor: 1 }]
- tipo: tabla
  titulo: Cojas
  columnas: [A, B]
  filas: [[1]]
- { tipo: cifra, titulo: Bien, valor: 3 }
- 7
- tipo: barras
  titulo: Con negativo
  barras: [{ etiqueta: A, valor: -5 }, { etiqueta: B, valor: 5 }]
`);
    expect(b).toEqual([{ kind: 'figure', title: 'Bien', value: 3, unit: null, change: null, period: null }]);
    expect(skipped.map((s) => s.index)).toEqual([0, 1, 2, 4, 5]);
    expect(skipped[4]?.reason).toMatch(/negativo/);
    expect(skipped[0]?.reason).toMatch(/embudo/);
    expect(skipped[2]?.reason).toMatch(/2 celdas/);
  });

  it('draws at most six, and anything but a list is none', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ tipo: 'cifra', titulo: `C${i}`, valor: i }));
    const r = readDecisionBlocks(many);
    expect(r.blocks).toHaveLength(6);
    expect(r.skipped.map((s) => s.index)).toEqual([6, 7]);
    expect(readDecisionBlocks({ tipo: 'cifra' })).toEqual({ blocks: [], skipped: [] });
    expect(readDecisionBlocks(undefined)).toEqual({ blocks: [], skipped: [] });
  });
});

describe('bloques in a por-decidir file', () => {
  const FILE = `area: finanzas
tipo: precio
pregunta: ¿Subimos el pan?
contexto: Recupera el margen.
propone: finanzas
creada: 2026-12-09
`;

  it('never refuses the decision for them, and keeps them as written', () => {
    expect(readDecision('finanzas-pan', `${FILE}bloques:\n  - tipo: embudo\n`).bloques).toEqual([{ tipo: 'embudo' }]);
    expect(readDecision('finanzas-pan', `${FILE}bloques: mucho\n`)).not.toHaveProperty('bloques');
  });

  it('writes them back as they came', () => {
    const bloques = [{ tipo: 'cifra', titulo: 'Margen', valor: 38, unidad: '%' }];
    const d = readDecision('finanzas-pan', FILE);
    expect(readDecision('finanzas-pan', writeDecision({ ...d, bloques })).bloques).toEqual(bloques);
  });
});

describe('the blocks stored on a decision row', () => {
  it('keeps only the kinds this app draws, and none when the column is absent', () => {
    const bars = { kind: 'bars', title: 'T', unit: null, bars: [] };
    expect(drawableBlocks([bars, { kind: 'embudo' }, null, 'x'])).toEqual([bars]);
    // A shape this app can't draw (a newer sync's) is left out, never a crash.
    expect(drawableBlocks([{ kind: 'bars', title: 'T' }, { kind: 'table', title: 'T', header: [] }, { kind: 'series', title: 'S' }])).toEqual([]);
    expect(drawableBlocks(null)).toEqual([]);
    expect(drawableBlocks({ kind: 'bars' })).toEqual([]);
    expect(decisionFromRow({ id: 'd' } as Parameters<typeof decisionFromRow>[0]).blocks).toEqual([]);
  });
});
