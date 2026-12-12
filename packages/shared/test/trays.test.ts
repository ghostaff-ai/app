import { describe, expect, it } from 'vitest';
import { readTray, trayAnswerTime, trayGuide, trayNameOf, writeTrayAnswer } from '../src/record/trays';
import { TRAY_LIMITS } from '../src/trays';

// An agent's tray (docs/plans/ongoing/sede-and-trays.md, «A tray»).

const FILE = `# Written by the agent; \`respuesta\` by Ghostaff when a person answers.
titulo: Radar
explica: Organizadores que encontré y aún no están en el embudo.
acciones:                     # the first is the yes
  - { id: embudo, etiqueta: Al embudo }
  - { id: descartar, etiqueta: Descartar }
elementos:
  - id: asesmus-araba         # stable across runs
    titulo: Delegación de Asesmus en Araba
    detalle: Álava · valederos de Asesmus
    texto: Torneos valederos en bares de Amurrio y Llodio.
    enlace: https://www.asesmus.com/torneos
    etiquetas: [Recurrente]
    nuevo_campo: lo ignora
  - id: club-norte
    titulo: Club Norte
  - id: ya-visto
    titulo: Ya visto
    respuesta:
      accion: descartar
      por: Álvaro
      fecha: 2026-12-08T10:00:00+01:00
`;

describe('readTray', () => {
  it('reads the tray and its waiting items into the app’s words, ignoring an unknown field', () => {
    const t = readTray(FILE);
    expect(t.title).toBe('Radar');
    expect(t.explanation).toBe('Organizadores que encontré y aún no están en el embudo.');
    expect(t.actions).toEqual([
      { id: 'embudo', label: 'Al embudo' },
      { id: 'descartar', label: 'Descartar' },
    ]);
    expect(t.items).toEqual([
      {
        id: 'asesmus-araba',
        title: 'Delegación de Asesmus en Araba',
        detail: 'Álava · valederos de Asesmus',
        text: 'Torneos valederos en bares de Amurrio y Llodio.',
        link: 'https://www.asesmus.com/torneos',
        tags: ['Recurrente'],
      },
      { id: 'club-norte', title: 'Club Norte', detail: null, text: null, link: null, tags: [] },
    ]);
    expect(t.answered).toEqual(['ya-visto']);
    expect(t.skipped).toEqual([]);
  });

  it('reads what an item has to be seen, and skips one the app could not play, saying which', () => {
    const t = readTray(`titulo: Piezas
acciones: [{ id: si, etiqueta: Sí }, { id: no, etiqueta: No }]
elementos:
  - { id: reel, titulo: Reel, medios: ['gs://org-reels/videos/a b.mp4', 'https://www.instagram.com/p/ABCdef_1-2/'] }
  - { id: panel, titulo: Panel, medios: ['https://panel.example.com/reel'] }
`);
    expect(t.items).toHaveLength(1);
    expect(t.items[0]!.media).toEqual([
      { kind: 'video', url: 'gs://org-reels/videos/a b.mp4' },
      { kind: 'instagram', url: 'https://www.instagram.com/p/ABCdef_1-2/' },
    ]);
    expect(t.skipped).toEqual([{ index: 1, reason: expect.stringMatching(/^«panel»: medios\[0\]: .*gs:\/\//) }]);
  });

  it('skips and names an item over the limits or malformed; the rest show', () => {
    const t = readTray(`titulo: R
acciones: [{ id: si, etiqueta: Sí }, { id: no, etiqueta: No }]
elementos:
  - { id: bien, titulo: Bien }
  - { id: largo, titulo: '${'x'.repeat(TRAY_LIMITS.text + 1)}' }
  - { id: Mal Id, titulo: X }
  - { id: sin-titulo }
  - { id: bien, titulo: Otra vez }
  - { id: enlace-raro, titulo: X, enlace: 'ftp://x' }
  - solo texto
`);
    expect(t.items.map((i) => i.id)).toEqual(['bien']);
    expect(t.skipped.map((s) => s.index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(t.skipped[0]!.reason).toBe(`«largo»: titulo pasa de ${TRAY_LIMITS.text} caracteres`);
    expect(t.skipped[2]!.reason).toBe('«sin-titulo»: falta titulo');
    expect(t.skipped[3]!.reason).toBe('«bien»: id repetido');
  });

  it('shows at most the limit of items, naming the rest', () => {
    const items = Array.from({ length: TRAY_LIMITS.items + 2 }, (_, i) => `  - { id: e${i}, titulo: E${i} }`).join('\n');
    const t = readTray(`titulo: R\nacciones: [{ id: si, etiqueta: Sí }, { id: no, etiqueta: No }]\nelementos:\n${items}\n`);
    expect(t.items).toHaveLength(TRAY_LIMITS.items);
    expect(t.skipped.map((s) => s.reason)).toEqual([`«e300»: pasa de ${TRAY_LIMITS.items} elementos`, `«e301»: pasa de ${TRAY_LIMITS.items} elementos`]);
  });

  it('refuses a whole file it can’t read, saying why', () => {
    expect(() => readTray('titulo: [')).toThrow(/YAML/);
    expect(() => readTray('- a')).toThrow(/mapa/);
    expect(() => readTray('acciones: []')).toThrow(/titulo/);
    expect(() => readTray('titulo: R\nacciones: [{ id: si, etiqueta: Sí }]')).toThrow(/acciones/);
    expect(() => readTray('titulo: R\nacciones: [{ id: si, etiqueta: Sí }, { id: si, etiqueta: Otra }]')).toThrow(/repetidos/);
    expect(() => readTray('titulo: R\nacciones: [{ id: a, etiqueta: A }, { id: b, etiqueta: B }]\nelementos: nada')).toThrow(/lista/);
    expect(() => readTray(`titulo: R\nexplica: '${'x'.repeat(TRAY_LIMITS.fileBytes)}'`)).toThrow(/KB/);
  });

  it('takes no number for an id, which would lose its zeros, and no empty answer as one', () => {
    const t = readTray('titulo: R\nacciones: [{ id: a, etiqueta: A }, { id: b, etiqueta: B }]\nelementos:\n  - { id: 007, titulo: X }\n  - { id: \'007\', titulo: Y }\n  - { id: vacio, titulo: Z, respuesta: {} }\n  - { id: nada, titulo: W, respuesta: \'\' }\n');
    expect(t.items.map((i) => i.id)).toEqual(['007', 'vacio', 'nada']);
    expect(t.skipped[0]!.reason).toMatch(/entre comillas/);
    expect(t.answered).toEqual([]);
  });

  it('reads an action that asks for words, and refuses anything but true or false there', () => {
    const t = readTray('titulo: R\nacciones: [{ id: bien, etiqueta: Bien así }, { id: yo, etiqueta: Yo hubiera puesto…, pide_nota: true }, { id: no, etiqueta: No, pide_nota: false }]\n');
    expect(t.actions).toEqual([
      { id: 'bien', label: 'Bien así' },
      { id: 'yo', label: 'Yo hubiera puesto…', needsNote: true },
      { id: 'no', label: 'No' },
    ]);
    expect(() => readTray('titulo: R\nacciones: [{ id: a, etiqueta: A, pide_nota: sí }, { id: b, etiqueta: B }]')).toThrow(/pide_nota/);
  });

  it('takes a tray with no items yet', () => {
    expect(readTray('titulo: R\nacciones: [{ id: a, etiqueta: A }, { id: b, etiqueta: B }, { id: c, etiqueta: C }]\n').items).toEqual([]);
  });
});

describe('writeTrayAnswer', () => {
  const answer = { accion: 'embudo', nota: ' Habla con el delegado ', por: 'Jaime Rubio', fecha: '2026-12-09T18:02:00+01:00' };

  it('writes the answer under the item, keeping the agent’s comments and order', () => {
    const out = writeTrayAnswer(FILE, 'asesmus-araba', answer);
    expect(out).toContain('# Written by the agent');
    expect(out).toContain('# stable across runs');
    expect(out).toContain('# the first is the yes');
    expect(out).toContain('nuevo_campo: lo ignora\n    respuesta:\n      accion: embudo\n      nota: Habla con el delegado\n      por: Jaime Rubio\n      fecha: 2026-12-09T18:02:00+01:00\n  - id: club-norte');
    const read = readTray(out);
    expect(read.items.map((i) => i.id)).toEqual(['club-norte']);
    expect(read.answered).toEqual(['asesmus-araba', 'ya-visto']);
  });

  it('writes an item written on one line as a block, so the answer reads under it', () => {
    const out = writeTrayAnswer('titulo: R\nacciones: [{ id: si, etiqueta: Sí }, { id: no, etiqueta: No }]\nelementos:\n  - { id: uno, titulo: Uno }\n', 'uno', { accion: 'no', por: 'Ana', fecha: 'f' });
    expect(out).toBe('titulo: R\nacciones: [ { id: si, etiqueta: Sí }, { id: no, etiqueta: No } ]\nelementos:\n  - id: uno\n    titulo: Uno\n    respuesta:\n      accion: no\n      por: Ana\n      fecha: f\n');
  });

  it('refuses an item that is gone, already answered, or an action the tray lacks: the record wins', () => {
    expect(() => writeTrayAnswer(FILE, 'otro', answer)).toThrow('«otro» ya no está en la bandeja');
    expect(() => writeTrayAnswer(FILE, 'ya-visto', answer)).toThrow('«ya-visto» ya tiene respuesta');
    expect(() => writeTrayAnswer(FILE, 'club-norte', { ...answer, accion: 'archivar' })).toThrow('«archivar» no es una de las acciones de la bandeja');
  });
});

describe('the rest', () => {
  it('names a tray by its file, and nothing else', () => {
    expect(trayNameOf('radar.yaml')).toBe('radar');
    expect(trayNameOf('piezas-2.yaml')).toBe('piezas-2');
    expect(trayNameOf('README.md')).toBeNull();
    expect(trayNameOf('Radar.yaml')).toBeNull();
    expect(trayNameOf('.yaml')).toBeNull();
  });

  it('stamps an answer with the minute and Madrid’s offset, in winter and in summer', () => {
    expect(trayAnswerTime(new Date('2026-12-09T17:02:30Z'))).toBe('2026-12-09T18:02:00+01:00');
    expect(trayAnswerTime(new Date('2026-07-01T08:00:00Z'))).toBe('2026-07-01T10:00:00+02:00');
  });

  it('tells an agent where its trays are and that it never writes the answer', () => {
    const g = trayGuide('comercial');
    expect(g).toContain('`agentes/comercial/bandejas/<nombre>.yaml`');
    expect(g).toContain('nunca la escribas tú');
    expect(g).toContain('quita del fichero los elementos respondidos');
    expect(g).toContain('`pide_nota: true`');
  });
});
