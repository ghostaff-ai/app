import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { type Block, BLOCK_LIMITS, drawableBlocks, forOlderApps } from '../src/blocks';
import { blocksLines, isBlocksPart, messageBlocks } from '../src/chat';
import { photoForOlderApps } from '../src/photo';
import { BLOCK_TYPES, blockTypesFormat, readBlock, readBlocks } from '../src/record/blocks';
import { drawableProposal, listPhotoProposals } from '../src/services';
import { photoFormat, readPhoto } from '../src/record/photo';
import { answers } from './answers';

// The catalogue of blocks (sede-and-trays.md, decision 7): one reader for a photo, a decision and a
// chat message, and what the app keeps of what is stored.
const one = (y: string) => readBlock(parse(y));

const COHORTS = `
tipo: cohortes
titulo: Siguen jugando, por mes de alta
unidad: '%'
periodo: mes
destacar: nov 2026
filas:
  - { cohorte: oct 2026, valores: [100, 41, 33, 30] }
  - { cohorte: nov 2026, valores: [100, 48, 39] }
  - { cohorte: dic 2026, valores: [100] }
`;

describe('cohortes', () => {
  it('reads each cohort with its values by period, and the one to set apart', () => {
    expect(one(COHORTS)).toEqual({
      kind: 'cohorts',
      title: 'Siguen jugando, por mes de alta',
      unit: '%',
      period: 'mes',
      cohorts: [
        { label: 'oct 2026', values: [100, 41, 33, 30] },
        { label: 'nov 2026', values: [100, 48, 39] },
        { label: 'dic 2026', values: [100] },
      ],
      highlight: 'nov 2026',
    });
  });

  it('needs no unit, period or highlight; names the highlighted as its cohort is written', () => {
    const b = one(`{ tipo: cohortes, titulo: T, destacar: OCT, filas: [{ cohorte: oct, valores: [3, 2] }] }`);
    expect(b).toMatchObject({ unit: null, period: null, highlight: 'oct' });
    expect(one(`{ tipo: cohortes, titulo: T, filas: [{ cohorte: oct, valores: [3] }] }`)).toMatchObject({ highlight: null });
    expect(one(`{ tipo: cohortes, titulo: T, destacar: '', filas: [{ cohorte: oct, valores: [3] }] }`)).toMatchObject({ highlight: null });
  });

  it('reads a cohort written as a date as its day', () => {
    expect(one(`{ tipo: cohortes, titulo: T, filas: [{ cohorte: 2026-10-01, valores: [3] }] }`)).toMatchObject({ cohorts: [{ label: '2026-10-01', values: [3] }] });
  });

  it('refuses, saying why, what it cannot draw', () => {
    const cohort = (i: number) => `{ cohorte: c${i}, valores: [1] }`;
    const rows = (n: number) => `[${Array.from({ length: n }, (_, i) => cohort(i)).join(', ')}]`;
    const bad: Array<[string, RegExp]> = [
      [`{ tipo: cohortes, titulo: T }`, /necesitan filas/],
      [`{ tipo: cohortes, titulo: T, filas: [] }`, /necesitan filas/],
      [`{ tipo: cohortes, titulo: T, filas: ${rows(BLOCK_LIMITS.cohorts + 1)} }`, /como mucho 12/],
      [`{ tipo: cohortes, titulo: T, filas: [{ cohorte: a, valores: [${Array(BLOCK_LIMITS.periods + 1).fill(1).join(', ')}] }] }`, /más de 24 periodos/],
      [`{ tipo: cohortes, titulo: T, filas: [{ cohorte: a, valores: [] }] }`, /lista de números/],
      [`{ tipo: cohortes, titulo: T, filas: [{ cohorte: a, valores: [1, x] }] }`, /valores\[1\] debe ser un número/],
      [`{ tipo: cohortes, titulo: T, filas: [{ valores: [1] }] }`, /cohorte debe ser texto/],
      [`{ tipo: cohortes, titulo: T, filas: [7] }`, /mapa/],
      [`{ tipo: cohortes, titulo: T, filas: [{ cohorte: a, valores: [1] }, { cohorte: A, valores: [2] }] }`, /«A» está repetida/],
      [`{ tipo: cohortes, titulo: T, destacar: b, filas: [{ cohorte: a, valores: [1] }] }`, /destacar «b» no es ninguna/],
      [`{ tipo: cohortes, filas: [{ cohorte: a, valores: [1] }] }`, /titulo/],
    ];
    for (const [y, why] of bad) expect(() => one(y), y).toThrow(why);
    // At the limits it is read.
    expect(one(`{ tipo: cohortes, titulo: T, filas: ${rows(BLOCK_LIMITS.cohorts)} }`)).toMatchObject({ kind: 'cohorts' });
  });
});

describe('one reader for every place', () => {
  it('knows every type, and says which there are for one it does not', () => {
    expect(BLOCK_TYPES).toEqual(['meta', 'cifra', 'serie', 'titulares', 'lista', 'barras', 'tabla', 'cohortes', 'medidores', 'desglose', 'tramos']);
    expect(() => one('{ tipo: embudo }')).toThrow(/embudo.*cohortes/);
    expect(() => one('{ tipo: constructor }')).toThrow(/constructor/);
    expect(() => one('{ tipo: toString }')).toThrow(/toString/);
  });

  it('reads up to a limit, naming what it skipped', () => {
    const r = readBlocks([{ tipo: 'cifra', titulo: 'A', valor: 1 }, { tipo: 'embudo' }, { tipo: 'cifra', titulo: 'B', valor: 2 }, { tipo: 'cifra', titulo: 'C', valor: 3 }], 2);
    expect(r.blocks.map((b) => (b.kind === 'figure' ? b.title : ''))).toEqual(['A', 'B']);
    expect(r.skipped).toEqual([
      { index: 1, reason: expect.stringMatching(/embudo/) },
      { index: 3, reason: 'pasa de 2 bloques' },
    ]);
    expect(readBlocks('nada', 4)).toEqual({ blocks: [], skipped: [] });
  });

  it('a photo takes bars, a table and cohorts, and tells its agent how', () => {
    const p = readPhoto(`bloques:
  - tipo: barras
    titulo: Por provincia
    barras: [{ etiqueta: Madrid, valor: 3 }, { etiqueta: Álava, valor: 2, marcada: true }]
  - { tipo: tabla, titulo: Torneos, columnas: [Sitio, Jugados], filas: [[Bar Pepe, 4]] }
  - ${COHORTS.trim().split('\n').join('\n    ')}
propuesta:
  motivo: Para ver si los de noviembre aguantan.
  bloque: { tipo: cohortes, titulo: Vuelven por semana, filas: [{ cohorte: s1, valores: [100, 50] }] }
`);
    expect(p.skipped).toEqual([]);
    expect(p.blocks.map((b) => b.kind)).toEqual(['bars', 'table', 'cohorts']);
    expect(p.proposal?.block.kind).toBe('cohorts');
    const format = photoFormat().join('\n');
    for (const t of BLOCK_TYPES) expect(format).toContain(`\`${t}\``);
    expect(blockTypesFormat().find((l) => l.startsWith('- `cohortes`'))).toMatch(/destacar/);
  });
});

const figure: Block = { kind: 'figure', title: 'Jugadores', value: 3, unit: null, change: null, period: null };
const cohorts = one(COHORTS);

describe('what the app keeps of stored blocks', () => {
  it('draws only the kinds and shapes it knows: a newer engine’s are left out, never a crash', () => {
    expect(drawableBlocks([figure, cohorts, { kind: 'embudo', title: 'x' }, null, 'x'])).toEqual([figure, cohorts]);
    expect(
      drawableBlocks([
        { kind: 'cohorts', title: 'T', cohorts: [] },
        { kind: 'cohorts', title: 'T', cohorts: [{ label: 'a', values: ['1'] }] },
        { kind: 'cohorts', title: 'T' },
        { kind: 'figure', title: 'F' },
        { kind: 'goal', title: 'G', points: [] },
        { kind: 'list', title: 'L' },
      ]),
    ).toEqual([]);
    expect(drawableBlocks({ kind: 'figure' })).toEqual([]);
    // A cohort with no values yet, a bar without a number, a kind named like Object's own: none drawn.
    expect(
      drawableBlocks([
        { kind: 'cohorts', title: 'T', cohorts: [{ label: 'a', values: [] }] },
        { kind: 'bars', title: 'B', bars: [{ label: 'a' }] },
        { kind: 'constructor', title: 'C' },
        { kind: 'toString' },
      ]),
    ).toEqual([]);
  });

  it('gives the apps from before 2026-12-09 a list naming each new kind, keeping the rest and the proposal’s title', () => {
    const update = { kind: 'list', title: 'Siguen jugando, por mes de alta', items: [{ title: 'Actualiza Ghostaff para ver este gráfico.', detail: null, state: null }] };
    expect(forOlderApps(figure)).toBe(figure);
    expect(forOlderApps(cohorts)).toEqual(update);
    const older = photoForOlderApps([figure, cohorts], { title: 'Siguen jugando, por mes de alta', why: 'Por qué', block: cohorts });
    expect(older).toEqual({ blocks: [figure, update], proposal: { title: 'Siguen jugando, por mes de alta', why: 'Por qué', block: update } });
    expect(photoForOlderApps([], null)).toEqual({ blocks: [], proposal: null });
  });
});

describe('blocks in a chat message', () => {
  const parts = [{ type: 'text', text: 'Noviembre aguanta mejor.' }, { type: 'blocks', blocks: [cohorts, { kind: 'embudo' }] }, { type: 'blocks', blocks: 'x' }];

  it('draws those this app knows, and reads to an agent as their titles', () => {
    expect(parts.filter(isBlocksPart)).toHaveLength(1);
    expect(messageBlocks(parts)).toEqual([cohorts]);
    expect(blocksLines(parts)).toEqual(['(Dibujado debajo: «Siguen jugando, por mes de alta»)']);
    expect(blocksLines([{ type: 'text', text: 'Hola' }])).toEqual([]);
  });
});

describe('the proposals Decisiones shows', () => {
  const bars = { kind: 'bars', title: 'Por provincia', unit: null, bars: [{ label: 'Madrid', value: 3, marked: false }] };

  it('keeps a stored proposal only when this app can draw its block', () => {
    expect(drawableProposal({ title: 'Por provincia', why: 'Por qué', block: bars })).toEqual({ title: 'Por provincia', why: 'Por qué', block: bars });
    expect(drawableProposal({ title: 'Ventas', why: null, block: { kind: 'embudo' } })).toBeNull();
    expect(drawableProposal({ why: null, block: bars })).toBeNull();
    expect(drawableProposal(null)).toBeNull();
  });

  it('reads the whole proposal, and leaves out one it can’t draw or of an agent the person may not talk to', async () => {
    const asked: string[] = [];
    const rows = [
      { agent_id: 'a1', proposal: { title: 'Por provincia', why: null, block: bars }, updated_at: '2026-12-09T10:00:00Z', agents: { name: 'Comercial', ghost: 'base' } },
      { agent_id: 'a2', proposal: { title: 'Ventas', why: null, block: { kind: 'embudo' } }, updated_at: '2026-12-09T10:00:00Z', agents: { name: 'Ventas', ghost: 'base' } },
      { agent_id: 'a3', proposal: { title: 'Por provincia', why: null, block: bars }, updated_at: '2026-12-09T10:00:00Z', agents: { name: 'Legal', ghost: 'base' } },
    ];
    const query = {
      select: (cols: string) => (asked.push(`select ${cols}`), query),
      eq: () => query,
      not: (col: string) => (asked.push(`not ${col}`), query),
      then: answers(() => ({ data: rows, error: null })),
    };
    const levels = [
      { agent_id: 'a1', level: 'talk' },
      { agent_id: 'a2', level: 'talk' },
      { agent_id: 'a3', level: 'read' },
    ];
    const client = { from: () => query, rpc: async () => ({ data: levels, error: null }) } as unknown as SupabaseClient;
    const cards = await listPhotoProposals(client, 'o');
    expect(asked).toEqual([expect.stringContaining('proposal:drawn_proposal'), 'not drawn_proposal']);
    expect(cards.map((c) => [c.agent?.name, c.proposal?.block])).toEqual([['Comercial', bars]]);
  });
});

describe('medidores, desglose y tramos', () => {
  it('reads rings, with null for a reading that is not there yet', () => {
    expect(one(`{ tipo: medidores, titulo: Hoy, medidores: [{ etiqueta: Sueño, valor: 440, maximo: 480, texto: 7 h 20, color: celeste }, { etiqueta: Recuperación, valor: null, maximo: 100, unidad: '%', tono: bien }] }`)).toEqual({
      kind: 'gauges',
      title: 'Hoy',
      gauges: [
        { label: 'Sueño', value: 440, max: 480, text: '7 h 20', unit: null, detail: null, tone: null, color: 'sky' },
        { label: 'Recuperación', value: null, max: 100, text: null, unit: '%', detail: null, tone: 'good', color: null },
      ],
    });
  });

  it('reads the rows of a breakdown, and stages by the name of their lane', () => {
    expect(one(`{ tipo: desglose, titulo: T, comparado: frente a ayer, filas: [{ etiqueta: Eficiencia, valor: 92 %, nivel: 3 }, { etiqueta: Pulso, valor: 52.5, cambio: baja, tono: bien }] }`)).toMatchObject({
      against: 'frente a ayer',
      readings: [{ value: '92 %', level: 3, move: null }, { value: '52,5', level: null, move: 'down', tone: 'good' }],
    });
    expect(one(`{ tipo: tramos, titulo: T, inicio: "23:50", carriles: [{ nombre: Ligero }, { nombre: Profundo, detalle: 1 h }], tramos: [[ligero, 20], [Profundo, 60]] }`)).toMatchObject({
      start: '23:50',
      spans: [{ lane: 0, minutes: 20 }, { lane: 1, minutes: 60 }],
    });
  });

  it('a series carries what is usual', () => {
    expect(one(`{ tipo: serie, titulo: T, normal: [50, 56], puntos: [[lun, 52]] }`)).toMatchObject({ normal: [50, 56] });
    expect(one(`{ tipo: serie, titulo: T, destacado: 52–158, nota: ayer, puntos: [[lun, 52]] }`)).toMatchObject({ said: '52–158', note: 'ayer' });
    expect(one(`{ tipo: serie, titulo: T, puntos: [[lun, 52]] }`)).not.toHaveProperty('normal');
  });

  it.each([
    [`{ tipo: medidores, titulo: T }`, /necesitan medidores/],
    [`{ tipo: medidores, titulo: T, medidores: [{ etiqueta: A, maximo: 1 }] }`, /null si aún no hay dato/],
    [`{ tipo: medidores, titulo: T, medidores: [{ etiqueta: A, valor: 1, maximo: 0 }] }`, /mayor que cero/],
    [`{ tipo: medidores, titulo: T, medidores: [{ etiqueta: A, valor: 1, maximo: 2, tono: verde }] }`, /tono debe ser bien/],
    [`{ tipo: desglose, titulo: T, filas: [{ etiqueta: A, valor: x, nivel: 4 }] }`, /nivel debe ser 1, 2 o 3/],
    [`{ tipo: tramos, titulo: T, inicio: "25:00", carriles: [{ nombre: A }], tramos: [[A, 1]] }`, /HH:MM/],
    [`{ tipo: tramos, titulo: T, inicio: "23:00", carriles: [{ nombre: A }], tramos: [[B, 1]] }`, /no es ningún carril/],
    [`{ tipo: serie, titulo: T, normal: [5, 5], puntos: [[a, 1]] }`, /de menos a más/],
  ])('refuses %s', (y, why) => {
    expect(() => one(y)).toThrow(why);
  });
});
