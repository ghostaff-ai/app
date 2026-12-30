import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { drawableBlock, type GoalBlock } from '../src/blocks';
import { arrangeWidgets } from '../src/widgets';
import { goalPace } from '../src/photo';
import { blockTypesFormat, percentChange, readBlock } from '../src/record/blocks';
import { nextStart } from '../src/schedule';

// What a widget has to tell beyond its first shape (widget-content.md): the optional keys an agent may add to a block,
// each read strictly, and what Ghostaff works out by itself (a goal's pace, when an agent next starts).
const one = (y: string) => readBlock(parse(y));

describe('titulares', () => {
  it('reads the headline and its figures', () => {
    expect(
      one(`
tipo: titulares
titular: El vídeo de mus a ciegas triplica al resto
cifras:
  - { valor: 12, etiqueta: vídeos revisados }
  - { valor: +18 %, etiqueta: alcance 7 días, tono: bien }
hizo: Revisó TikTok
`),
    ).toEqual({
      kind: 'headlines',
      headline: 'El vídeo de mus a ciegas triplica al resto',
      stats: [
        { value: '12', label: 'vídeos revisados', tone: null },
        { value: '+18 %', label: 'alcance 7 días', tone: 'good' },
      ],
      did: 'Revisó TikTok',
      found: null,
      changes: null,
    });
  });

  it('is enough with a headline alone, and stays as it was without one', () => {
    expect(one('{ tipo: titulares, titular: Todo en orden }')).toMatchObject({ headline: 'Todo en orden', did: null });
    expect(one('{ tipo: titulares, hizo: Revisó TikTok }')).toEqual({ kind: 'headlines', did: 'Revisó TikTok', found: null, changes: null });
  });

  it('refuses a fourth figure, one without a label and a tone that is not one', () => {
    const cifra = '{ valor: 1, etiqueta: a }';
    expect(() => one(`{ tipo: titulares, titular: x, cifras: [${[cifra, cifra, cifra, cifra].join(', ')}] }`)).toThrow(/como mucho 3 cifras/);
    expect(() => one('{ tipo: titulares, titular: x, cifras: [{ valor: 1 }] }')).toThrow(/cifras\[0\]\.etiqueta/);
    expect(() => one('{ tipo: titulares, titular: x, cifras: [{ valor: 1, etiqueta: a, tono: rojo }] }')).toThrow(/bien, normal, atencion/);
    expect(() => one('{ tipo: titulares, titular: x, cifras: [{ valor: 1, etiqueta: a, tono: constructor }] }')).toThrow(/bien, normal, atencion/);
    expect(() => one('{ tipo: titulares, hizo: x, cifras: [{ valor: 1, etiqueta: a }] }')).toThrow(/necesitan su titular/);
  });

  it('is called «Última ejecución» among the widgets until people name it, and keeps its ref', () => {
    const [w] = arrangeWidgets([one('{ tipo: titulares, hizo: x }')]);
    expect([w!.name, w!.ref.title]).toEqual(['Última ejecución', 'Titulares']);
    expect(arrangeWidgets([w!.block], { order: [], widgets: [{ kind: 'headlines', title: 'Titulares', name: 'Novedades' }] })[0]!.name).toBe('Novedades');
  });
});

describe('lista', () => {
  it('reads when an item is due, who asks for it and how far along it is', () => {
    const b = one(`
tipo: lista
titulo: Pendientes
elementos:
  - { titulo: Aprobar presupuesto, estado: espera, pide: Captación, fecha: 2026-12-29 }
  - { titulo: Grabar clips, avance: [3, 5] }
`);
    expect(b).toMatchObject({ items: [{ title: 'Aprobar presupuesto', state: 'waiting', by: 'Captación', due: '2026-12-29' }, { title: 'Grabar clips', progress: [3, 5] }] });
    expect((b as { items: object[] }).items[1]).toEqual({ title: 'Grabar clips', detail: null, state: null, progress: [3, 5] });
  });

  it('refuses a date that is not one and a progress past its total', () => {
    expect(() => one('{ tipo: lista, titulo: P, elementos: [{ titulo: a, fecha: mañana }] }')).toThrow(/elementos\[0\]\.fecha debe ser una fecha/);
    expect(() => one('{ tipo: lista, titulo: P, elementos: [{ titulo: a, avance: [6, 5] }] }')).toThrow(/hechos entre 0 y total/);
    expect(() => one('{ tipo: lista, titulo: P, elementos: [{ titulo: a, avance: [1, 0] }] }')).toThrow(/hechos entre 0 y total/);
    expect(() => one('{ tipo: lista, titulo: P, elementos: [{ titulo: a, avance: 3 }] }')).toThrow(/\[hechos, total\]/);
  });
});

describe('cifra and serie', () => {
  it('reads a figure’s history, of two points or more', () => {
    expect(one('{ tipo: cifra, titulo: Caja, valor: 3, historia: [[lun, 1], [mar, 3]] }')).toMatchObject({ points: [['lun', 1], ['mar', 3]] });
    expect(() => one('{ tipo: cifra, titulo: Caja, valor: 3, historia: [[lun, 1]] }')).toThrow(/al menos dos puntos/);
    expect(one('{ tipo: cifra, titulo: Caja, valor: 3 }')).not.toHaveProperty('points');
  });

  it('reads a series’ period before, one value per point', () => {
    expect(one('{ tipo: serie, titulo: Ingresos, puntos: [[L, 1], [M, 2]], anterior: [3, 4] }')).toMatchObject({ previous: [3, 4] });
    expect(() => one('{ tipo: serie, titulo: Ingresos, puntos: [[L, 1], [M, 2]], anterior: [3] }')).toThrow(/un valor por punto \(2\)/);
    expect(() => one('{ tipo: serie, titulo: Ingresos, puntos: [[L, 1], [M, 2]], anterior: [3, x] }')).toThrow(/anterior\[1\] debe ser un número/);
    expect(one('{ tipo: serie, titulo: Ingresos, puntos: [[L, 1], [M, 2]], anterior: [] }')).not.toHaveProperty('previous');
  });
});

describe('tabla', () => {
  const tabla = (extra: string, filas = '[[Mus a ciegas, 41200, 2.12], [Señas, 11000, -0.031]]') => `{ tipo: tabla, titulo: Vídeos, columnas: [Vídeo, Vistas, Cambio], filas: ${filas}, ${extra} }`;

  it('reads the column to draw as a bar and the one that says how each row moved', () => {
    expect(one(tabla('barra: vistas, cambio: Cambio'))).toEqual({
      kind: 'table',
      title: 'Vídeos',
      header: ['Vídeo', 'Vistas', 'Cambio'],
      rows: [
        ['Mus a ciegas', '41200', '+212 %'],
        ['Señas', '11000', '-3,1 %'],
      ],
      measure: { column: 1, values: [41200, 11000] },
      delta: { column: 2, values: [2.12, -0.031] },
    });
  });

  it('refuses a column that is not there, the first one, cells that are not numbers and the same column twice', () => {
    expect(() => one(tabla('barra: Ventas'))).toThrow(/barra «Ventas» no es ninguna columna/);
    expect(() => one(tabla('barra: Vídeo'))).toThrow(/primera columna/);
    expect(() => one(tabla('barra: Vistas', '[[Mus, 41 k, 1]]'))).toThrow(/filas\[0\]\[1\] \(la columna de barra\) debe ser un número/);
    expect(() => one(tabla('barra: Vistas, cambio: Vistas'))).toThrow(/columnas distintas/);
    expect(() => one(tabla('barra: Cambio'))).toThrow(/negativos/);
  });

  it('says a change as people read it', () => {
    expect([percentChange(0.08), percentChange(-0.031), percentChange(0)]).toEqual(['+8 %', '-3,1 %', '+0 %']);
  });
});

describe('cohortes', () => {
  it('reads what the table says in a few words', () => {
    expect(one('{ tipo: cohortes, titulo: R, filas: [{ cohorte: oct, valores: [100, 40] }], nota: dic aguanta mejor }')).toMatchObject({ note: 'dic aguanta mejor' });
  });
});

describe('what is stored, written by an engine that may be newer', () => {
  it('drops an extra it can’t draw from and keeps the block, and leaves alone what fits', () => {
    expect(drawableBlock({ kind: 'headlines', did: 'x', found: null, changes: null, headline: 3, stats: { a: 1 } })).toEqual({ kind: 'headlines', did: 'x', found: null, changes: null });
    expect(drawableBlock({ kind: 'headlines', did: 'x', stats: [null] })).toEqual({ kind: 'headlines', did: 'x' });
    expect(drawableBlock({ kind: 'figure', title: 'Caja', value: 1, points: [['lun', 1]] })).toEqual({ kind: 'figure', title: 'Caja', value: 1 });
    expect(drawableBlock({ kind: 'series', title: 'S', points: [['L', 1], ['M', 2]], previous: [1] })).toEqual({ kind: 'series', title: 'S', points: [['L', 1], ['M', 2]] });
    expect(drawableBlock({ kind: 'table', title: 'T', header: ['a', 'b'], rows: [['x', '1']], measure: { column: 1 }, delta: { column: 1, values: [0.1, 0.2] } })).toEqual({ kind: 'table', title: 'T', header: ['a', 'b'], rows: [['x', '1']] });
    expect(drawableBlock({ kind: 'cohorts', title: 'C', cohorts: [{ label: 'oct', values: [1] }], note: { a: 1 } })).toEqual({ kind: 'cohorts', title: 'C', cohorts: [{ label: 'oct', values: [1] }] });
    expect(drawableBlock({ kind: 'list', title: 'L', items: [{ title: 'a', due: 20261228, by: 'Ana', progress: [1, 0] }] })).toEqual({ kind: 'list', title: 'L', items: [{ title: 'a', by: 'Ana' }] });
    const whole = { kind: 'list', title: 'L', items: [{ title: 'a', due: '2026-12-28', by: null, progress: [1, 2] }] };
    expect(drawableBlock(whole)).toBe(whole);
    const table = { kind: 'table', title: 'T', header: ['a', 'b'], rows: [['x', '1']], measure: { column: 1, values: [1] } };
    expect(drawableBlock(table)).toBe(table);
  });
});

describe('what the agents are told', () => {
  it('names every new key where its type is explained', () => {
    const line = (tipo: string) => blockTypesFormat().find((l) => l.startsWith(`- \`${tipo}\``))!;
    expect(line('titulares')).toMatch(/titular.*cifras.*tono/);
    expect(line('lista')).toMatch(/fecha.*pide.*avance/);
    expect(line('cifra')).toMatch(/historia/);
    expect(line('serie')).toMatch(/anterior/);
    expect(line('tabla')).toMatch(/barra.*cambio/);
    expect(line('cohortes')).toMatch(/nota/);
  });
});

describe('a goal’s pace', () => {
  const goal: GoalBlock = { kind: 'goal', title: 'Descargas', unit: null, base: 1000, from: '2026-03-01', target: 10000, by: '2026-03-31', points: [['2026-03-01', 1000], ['2026-03-19', 6400]] };

  it('says what it gains a day, what it needs a day and where it ends at this pace', () => {
    expect(goalPace(goal)).toEqual({ perDay: 300, neededPerDay: 300, daysLeft: 12, forecast: 10000 });
    expect(goalPace({ ...goal, points: [['2026-03-11', 2000]] })).toEqual({ perDay: 100, neededPerDay: 400, daysLeft: 20, forecast: 4000 });
  });

  it('counts towards the target for a goal that goes down', () => {
    expect(goalPace({ ...goal, base: 100, target: 40, points: [['2026-03-11', 90]] })).toEqual({ perDay: 1, neededPerDay: 2.5, daysLeft: 20, forecast: 70 });
  });

  it('has nothing to say on its first day, and needs nothing a day once its day has passed', () => {
    expect(goalPace({ ...goal, points: [['2026-03-01', 1000]] })).toBeNull();
    expect(goalPace({ ...goal, points: [['2026-04-02', 9000]] })).toMatchObject({ neededPerDay: null, daysLeft: 0, forecast: 9000 });
  });
});

describe('when an agent next starts', () => {
  const at = (iso: string) => new Date(iso);

  it('is the next time its line says, Madrid time, in winter and in summer', () => {
    expect(nextStart('30 7 * * *', at('2026-12-30T21:00:00Z'))).toEqual(at('2026-12-31T06:30:00Z'));
    expect(nextStart('30 7 * * *', at('2026-07-01T04:00:00Z'))).toEqual(at('2026-07-01T05:30:00Z'));
    expect(nextStart('30 7 * * *', at('2026-07-01T05:30:00Z'))).toEqual(at('2026-07-02T05:30:00Z'));
  });

  it('follows weekdays, several hours a day and a day of the month', () => {
    // 2026-12-30 is a Wednesday.
    expect(nextStart('0 9 * * 1,5', at('2026-12-30T12:00:00Z'))).toEqual(at('2027-01-01T08:00:00Z'));
    expect(nextStart('0 8-20/4 * * *', at('2026-12-30T12:00:00Z'))).toEqual(at('2026-12-30T15:00:00Z'));
    expect(nextStart('0 9 15 * *', at('2026-12-30T12:00:00Z'))).toEqual(at('2027-01-15T08:00:00Z'));
    expect(nextStart('0 9 2 * 0', at('2026-12-30T12:00:00Z'))).toEqual(at('2027-01-02T08:00:00Z'));
  });

  it('crosses the nights the clocks change', () => {
    expect(nextStart('30 7 * * *', at('2026-03-28T12:00:00Z'))).toEqual(at('2026-03-29T05:30:00Z'));
    expect(nextStart('30 7 * * *', at('2026-10-24T12:00:00Z'))).toEqual(at('2026-10-25T06:30:00Z'));
    expect(nextStart('* * * * *', at('2026-12-30T22:58:30Z'))).toEqual(at('2026-12-30T22:59:00Z'));
  });

  it('is none without a line or with one it cannot read', () => {
    expect(nextStart(null)).toBeNull();
    expect(nextStart('cada día')).toBeNull();
    expect(nextStart('0 9 * * MON')).toBeNull();
  });
});
