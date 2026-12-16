import { describe, expect, it } from 'vitest';
import type { GoalBlock } from '../src/blocks';
import { goalPathAt, goalVerdict, PHOTO_LIMITS } from '../src/photo';
import { moveBlock, agentPhotoPath, answerProposal, photoGuide, readPhoto } from '../src/record/photo';

const FILE = `
actualizado: 2026-11-27T09:12:00+01:00
bloques:
  - tipo: meta
    titulo: Vuelven a la semana siguiente
    unidad: '%'
    base: 22
    desde: 2026-09-01
    objetivo: 40
    fecha: 2027-03-31
    serie: [[2026-09-01, 22], [2026-11-24, 31]]
  - tipo: cifra
    titulo: Jugadores activos
    valor: 1284
    cambio: 0.06
    periodo: semana
  - tipo: serie
    titulo: Partidas por semana
    forma: barras
    puntos: [[2026-11-03, 3720], [2026-11-10, 3990]]
  - tipo: titulares
    hizo: Cuadró 39 de 42 movimientos.
  - tipo: lista
    titulo: Esta semana
    elementos:
      - { titulo: 'Reel', detalle: 'Mañana', estado: espera }
      - { titulo: 'Carrusel', estado: hecho }
`;

describe('readPhoto', () => {
  it('reads every block type into the app’s words', () => {
    const p = readPhoto(FILE);
    expect(p.skipped).toEqual([]);
    expect(p.updatedAt).toBe('2026-11-27T08:12:00.000Z');
    expect(p.blocks.map((b) => b.kind)).toEqual(['goal', 'figure', 'series', 'headlines', 'list']);
    expect(p.blocks[0]).toEqual({
      kind: 'goal',
      title: 'Vuelven a la semana siguiente',
      unit: '%',
      base: 22,
      from: '2026-09-01',
      target: 40,
      by: '2027-03-31',
      points: [
        ['2026-09-01', 22],
        ['2026-11-24', 31],
      ],
    });
    expect(p.blocks[1]).toEqual({ kind: 'figure', title: 'Jugadores activos', value: 1284, unit: null, change: 0.06, period: 'semana' });
    expect(p.blocks[2]).toMatchObject({ kind: 'series', shape: 'bars', points: [['2026-11-03', 3720], ['2026-11-10', 3990]] });
    expect(p.blocks[3]).toEqual({ kind: 'headlines', did: 'Cuadró 39 de 42 movimientos.', found: null, changes: null });
    expect(p.blocks[4]).toEqual({
      kind: 'list',
      title: 'Esta semana',
      items: [
        { title: 'Reel', detail: 'Mañana', state: 'waiting' },
        { title: 'Carrusel', detail: null, state: 'done' },
      ],
    });
  });

  it('skips a type it does not draw, and a broken block, naming why, and keeps the rest', () => {
    const p = readPhoto(`
bloques:
  - { tipo: grafico3d, titulo: Algo }
  - { tipo: cifra, titulo: Sin valor }
  - { tipo: cifra, titulo: Bien, valor: 3 }
`);
    expect(p.blocks).toHaveLength(1);
    expect(p.skipped[0]).toMatchObject({ index: 0, reason: expect.stringContaining('grafico3d') });
    expect(p.skipped[1]).toMatchObject({ index: 1, reason: expect.stringContaining('valor') });
  });

  it('draws text as text: markup is never anything else', () => {
    const p = readPhoto('bloques:\n  - { tipo: cifra, titulo: "<script>x</script>", valor: 1 }\n');
    expect(p.blocks[0]).toMatchObject({ title: '<script>x</script>' });
  });

  it('keeps to the limits', () => {
    const many = Array.from({ length: PHOTO_LIMITS.blocks + 2 }, (_, i) => `  - { tipo: cifra, titulo: C${i}, valor: ${i} }`).join('\n');
    const p = readPhoto(`bloques:\n${many}\n`);
    expect(p.blocks).toHaveLength(PHOTO_LIMITS.blocks);
    expect(p.skipped).toHaveLength(2);
    expect(() => readPhoto(`bloques: []\n# ${'x'.repeat(PHOTO_LIMITS.fileBytes)}`)).toThrow(/KB/);
  });

  it('throws only when the whole file cannot be read', () => {
    expect(() => readPhoto('bloques: [')).toThrow(/YAML/);
    expect(() => readPhoto('- una lista')).toThrow(/mapa/);
    expect(() => readPhoto('actualizado: hoy')).toThrow(/bloques/);
  });

  it('takes a goal with only today’s value, for an agent with no history yet', () => {
    const p = readPhoto('bloques:\n  - { tipo: meta, titulo: Seguidores, valor: 4120, base: 3000, desde: 2026-10-01, objetivo: 5000, fecha: 2027-01-31 }\n');
    expect(p.blocks[0]).toMatchObject({ kind: 'goal', points: [[expect.any(String), 4120]] });
  });
});

describe('goalVerdict', () => {
  const g = (last: number, target = 40): GoalBlock => ({
    kind: 'goal',
    title: 'x',
    unit: null,
    base: 20,
    from: '2026-01-01',
    target,
    by: '2026-12-31',
    points: [['2026-07-02', last]],
  });

  it('reads where the goal stands against its straight path', () => {
    expect(goalPathAt(g(0), '2026-07-02')).toBeCloseTo(30, 0);
    expect(goalVerdict(g(30))).toBe('on');
    expect(goalVerdict(g(35))).toBe('ahead');
    expect(goalVerdict(g(25))).toBe('behind');
  });

  it('works for a goal that goes down', () => {
    expect(goalVerdict({ ...g(5, 0), base: 20 })).toBe('ahead');
    expect(goalVerdict({ ...g(15, 0), base: 20 })).toBe('behind');
  });
});

describe('the agent’s guide', () => {
  it('names its own file, forbids inventing figures, and asks for a proposal when it has none', () => {
    expect(agentPhotoPath('producto')).toBe('agentes/producto/foto.yaml');
    const g = photoGuide('producto');
    expect(g).toContain('agentes/producto/foto.yaml');
    expect(g).toContain('Nunca inventes una cifra');
    expect(g).toContain('propón');
  });
});

describe('a proposal', () => {
  const FILE = [
    '# agentes/redes/foto.yaml',
    'actualizado: 2026-11-28T09:00:00Z',
    'bloques:',
    '  - { tipo: cifra, titulo: Seguidores, valor: 4120 }  # the one it keeps',
    'propuesta:',
    '  motivo: Para ver si los reels van a más.',
    '  bloque:',
    '    tipo: serie',
    '    titulo: Alcance por semana',
    '    forma: barras',
    '    puntos: [[2026-11-10, 1200], [2026-11-17, 1800]]',
    '',
  ].join('\n');

  it('is read beside the blocks, with why, and named by its title', () => {
    const p = readPhoto(FILE);
    expect(p.blocks).toHaveLength(1);
    expect(p.proposal).toMatchObject({ title: 'Alcance por semana', why: 'Para ver si los reels van a más.', block: { kind: 'series', shape: 'bars' } });
    expect(p.skipped).toEqual([]);
  });

  it('is skipped, saying why, when it can’t be drawn, was turned down, or is already there', () => {
    expect(readPhoto('bloques: []\npropuesta: { bloque: { tipo: embudo } }\n').skipped[0]).toEqual({ index: -1, reason: expect.stringMatching(/^la propuesta: tipo «embudo»/) });
    const declined = readPhoto(`${FILE}descartadas: [alcance por semana]\n`);
    expect(declined.proposal).toBeNull();
    expect(declined.skipped[0]!.reason).toMatch(/descartaron/);
    expect(readPhoto('bloques: [{ tipo: cifra, titulo: Seguidores, valor: 1 }]\npropuesta: { bloque: { tipo: cifra, titulo: Seguidores, valor: 2 } }\n').skipped[0]!.reason).toMatch(/ya hay/);
  });

  it('«Añadir» moves it to the end of the blocks and keeps the rest of the file as the agent wrote it', () => {
    const out = answerProposal(FILE, 'Alcance por semana', 'add');
    const p = readPhoto(out);
    expect(p.blocks.map((b) => b.kind)).toEqual(['figure', 'series']);
    expect(p.proposal).toBeNull();
    expect(out).toContain('# the one it keeps');
    expect(out).not.toContain('propuesta');
  });

  it('works on a photo with no blocks yet', () => {
    const out = answerProposal('bloques: []\npropuesta:\n  bloque: { tipo: cifra, titulo: Ventas, valor: 3 }\n', 'Ventas', 'add');
    expect(readPhoto(out).blocks).toEqual([expect.objectContaining({ kind: 'figure', title: 'Ventas' })]);
  });

  it('«Ahora no» drops it and writes its title in descartadas, so it is not proposed again', () => {
    const out = answerProposal(FILE, 'Alcance por semana', 'decline');
    const p = readPhoto(out);
    expect(p.blocks).toHaveLength(1);
    expect(p.proposal).toBeNull();
    expect(p.declined).toEqual(['Alcance por semana']);
    expect(readPhoto(answerProposal(`${out}propuesta: { bloque: { tipo: cifra, titulo: Otra, valor: 1 } }\n`, 'Otra', 'decline')).declined).toEqual(['Alcance por semana', 'Otra']);
  });

  it('refuses an answer to a proposal that has changed or gone since the person saw it', () => {
    expect(() => answerProposal(FILE, 'Seguidores', 'add')).toThrow(/ha cambiado/);
    expect(() => answerProposal('bloques: []\n', 'Seguidores', 'add')).toThrow(/ninguna propuesta/);
  });

  it('is in every agent’s guide: one at a time, never a declined one', () => {
    const g = photoGuide('redes');
    expect(g).toContain('`propuesta`');
    expect(g).toContain('Una propuesta cada vez');
    expect(g).toContain('descartadas');
  });
});

describe('a block a person puts away', () => {
  const FILE = 'actualizado: 2026-12-17T09:00:00+01:00\nbloques:\n  - { tipo: embudo, titulo: Alcance }\n  - { tipo: cifra, titulo: Alcance, valor: 5 } # el de hoy\n  - { tipo: serie, titulo: Alcance, puntos: [[2026-12-01, 1], [2026-12-08, 2]] }\n';

  it('goes whole into archivados, the one of its kind when two share a title, and comes back', () => {
    const away = moveBlock(FILE, { title: 'alcance ', kind: 'series' }, 'archive');
    expect(away).toContain('# el de hoy');
    expect(readPhoto(away).blocks.map((b) => b.kind)).toEqual(['figure']);
    expect(readPhoto(away).archived).toEqual([expect.objectContaining({ kind: 'series', points: [['2026-12-01', 1], ['2026-12-08', 2]] })]);
    const back = readPhoto(moveBlock(away, { title: 'Alcance', kind: 'series' }, 'restore'));
    expect(back.blocks.map((b) => b.kind)).toEqual(['figure', 'series']);
    expect(back.archived).toEqual([]);
  });

  it('refuses one that has gone, and a thirteenth brought back', () => {
    expect(() => moveBlock(FILE, { title: 'Otro', kind: 'figure' }, 'archive')).toThrow(/ya no está/);
    const full = `bloques:\n${Array.from({ length: 12 }, (_, i) => `  - { tipo: cifra, titulo: C${i}, valor: 1 }\n`).join('')}archivados:\n  - { tipo: cifra, titulo: Vieja, valor: 1 }\n`;
    expect(() => moveBlock(full, { title: 'Vieja', kind: 'figure' }, 'restore')).toThrow(/el máximo/);
  });

  it('is never proposed again, and the agent is told to leave it there', () => {
    const r = readPhoto('bloques: []\narchivados: [{ tipo: cifra, titulo: Vieja, valor: 1 }]\npropuesta: { bloque: { tipo: cifra, titulo: Vieja, valor: 2 } }\n');
    expect(r.proposal).toBeNull();
    expect(r.skipped[0]!.reason).toMatch(/archivaron/);
    expect(photoGuide('redes')).toContain('archivados');
  });
});

describe('a file near its limit', () => {
  const series = (t: string) => `  - tipo: serie\n    titulo: ${t}\n    puntos: [${Array.from({ length: 60 }, (_, i) => `[s${i}, ${100000 + i}]`).join(', ')}]\n`;
  const raw = (archived: number) => `bloques:\n${series('Vivo')}archivados:\n${Array.from({ length: archived }, (_, i) => series(`Viejo ${i}`)).join('')}`;

  it('is not wrapped, so a move never makes it grow', () => {
    const before = raw(5);
    expect(moveBlock(before, { title: 'Vivo', kind: 'series' }, 'archive').length).toBeLessThanOrEqual(before.length + 20);
  });

  it('drops the oldest archived ones before they fill it, never the one just put away', () => {
    const long = raw(29).replace(/puntos: \[/g, (m) => `nota: ${'x'.repeat(200)}\n    ${m}`);
    const out = moveBlock(long, { title: 'Vivo', kind: 'series' }, 'archive');
    expect(new TextEncoder().encode(out).length).toBeLessThanOrEqual(PHOTO_LIMITS.bytesWithArchived);
    expect(out).toContain('titulo: Vivo');
    expect(out).not.toContain('titulo: Viejo 0\n');
  });
});
