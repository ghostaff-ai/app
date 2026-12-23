import { describe, expect, it } from 'vitest';
import { planFileOf, planFilePath, planIdFor, readPlanMilestone, readPlanTask, writePlanMilestone, writePlanTask } from '../src/record/plan';

// The plan's files (docs/decisions/roadmap.md, «The record: plan/»).

const TASK = `# Dirección lo sacó del audio de Álvaro
titulo: Build de Android para la tienda
estado: en-marcha
quien: { agente: desarrollo }
hito: android-en-la-tienda
fecha: 2026-12-20
notas: Firmar con la clave de subida.
propone: Dirección
origen: { tipo: audio, mensaje: 0b7c3a52-1b2a-4c1e-9d55-3f0f8e2a6b11, por: Álvaro, fecha: 2026-12-17 }
creada: 2026-12-18
prioridad: alta   # a key Ghostaff doesn't know
`;

const MILESTONE = `titulo: Android en la tienda
mes: 2026-12
para: 2026-12-24
explica: Que quien tenga Android pueda usar Ghostaff desde Google Play.
nota: Va bien si la ficha está el viernes.
origen: { tipo: audio, mensaje: 0b7c3a52-1b2a-4c1e-9d55-3f0f8e2a6b11, por: Jaime Rubio, fecha: 2026-12-02 }
`;

describe('readPlanTask', () => {
  it('reads a task into the app’s words', () => {
    expect(readPlanTask(TASK)).toEqual({
      title: 'Build de Android para la tienda',
      state: 'doing',
      owner: { kind: 'agent', slug: 'desarrollo' },
      milestone: 'android-en-la-tienda',
      due: '2026-12-20',
      notes: 'Firmar con la clave de subida.',
      proposal: false,
      proposedBy: 'Dirección',
      doubt: null,
      origin: { kind: 'audio', messageId: '0b7c3a52-1b2a-4c1e-9d55-3f0f8e2a6b11', by: 'Álvaro', date: '2026-12-17', card: null },
      source: null,
      created: '2026-12-18',
      done: null,
    });
  });

  it('reads a person as the file names them, and a proposal with its doubt', () => {
    const t = readPlanTask('titulo: Llamar a la gestoría\nestado: por-hacer\nquien: { persona: Álvaro Pérez }\npropuesta: true\nduda: Lo dijo con un «igual».\n');
    expect(t).toMatchObject({ state: 'todo', owner: { kind: 'person', name: 'Álvaro Pérez' }, proposal: true, doubt: 'Lo dijo con un «igual».' });
  });

  it('refuses a file it can’t show, saying which key and why', () => {
    const bad: Array<[string, RegExp]> = [
      ['estado: hecha\n', /falta titulo/],
      ['titulo: X\n', /estado debe ser por-hacer, en-marcha, hecha/],
      ['titulo: X\nestado: done\n', /estado debe ser/],
      [`titulo: ${'x'.repeat(201)}\nestado: hecha\n`, /titulo pasa de 200/],
      ['titulo: X\nestado: hecha\nfecha: 2026-02-30\n', /fecha debe ser un día/],
      ['titulo: X\nestado: hecha\nquien: { agente: desarrollo, persona: Ana }\n', /quien debe ser/],
      ['titulo: X\nestado: hecha\nquien: { agente: Desarrollo }\n', /quien.agente/],
      ['titulo: X\nestado: hecha\nquien: Ana\n', /quien debe ser/],
      ['titulo: X\nestado: hecha\nhito: Android\n', /hito debe ser minúsculas/],
      ['titulo: X\nestado: hecha\npropuesta: sí\n', /propuesta debe ser true o false/],
      ['titulo: X\nestado: hecha\norigen: { tipo: correo }\n', /origen.tipo debe ser audio, mensaje, trello, app/],
      ['titulo: X\nestado: hecha\norigen: { tipo: audio, mensaje: 12 }\n', /origen.mensaje/],
      ['titulo: X\nestado: hecha\nnotas: [a, b]\n', /notas debe ser texto/],
      ['- a\n- b\n', /un mapa/],
      ['titulo: [\n', /no es YAML válido/],
      ['titulo: X\nestado: hecha\nfuente: ghostaff-ai/app\n', /fuente debe ser \{ repo/],
      ['titulo: X\nestado: hecha\nfuente: { plan: a, etapa: ready }\n', /fuente\.repo debe ser/],
      ['titulo: X\nestado: hecha\nfuente: { repo: app, plan: a, etapa: ready }\n', /fuente\.repo debe ser/],
      ['titulo: X\nestado: hecha\nfuente: { repo: Ghostaff-AI/app, plan: a, etapa: ready }\n', /fuente\.repo debe ser un repositorio en minúsculas/],
      ['titulo: X\nestado: hecha\nfuente: { repo: a/b, plan: Mi Plan, etapa: ready }\n', /fuente\.plan debe ser/],
      ['titulo: X\nestado: hecha\nfuente: { repo: a/b, etapa: ready }\n', /fuente\.plan debe ser/],
      ['titulo: X\nestado: hecha\nfuente: { repo: a/b, plan: a, etapa: hecha }\n', /fuente\.etapa debe ser ideas, ready, ongoing, retirado/],
      ['titulo: X\nestado: hecha\nfuente: { repo: a/b, plan: a }\n', /fuente\.etapa debe ser/],
      [`titulo: X\nestado: hecha\nnotas: ${'x'.repeat(20_001)}\n`, /pasa de 20 KB/],
    ];
    for (const [raw, why] of bad) expect(() => readPlanTask(raw), raw.slice(0, 60)).toThrow(why);
  });
});

describe('readPlanMilestone', () => {
  it('reads a milestone, open unless it says it is closed', () => {
    expect(readPlanMilestone(MILESTONE)).toEqual({
      title: 'Android en la tienda',
      month: '2026-12',
      due: '2026-12-24',
      explanation: 'Que quien tenga Android pueda usar Ghostaff desde Google Play.',
      closed: false,
      note: 'Va bien si la ficha está el viernes.',
      proposal: false,
      proposedBy: null,
      doubt: null,
      origin: { kind: 'audio', messageId: '0b7c3a52-1b2a-4c1e-9d55-3f0f8e2a6b11', by: 'Jaime Rubio', date: '2026-12-02', card: null },
    });
    expect(readPlanMilestone('titulo: Primeros 10 clientes\nmes: 2027-02\ncerrado: true\n').closed).toBe(true);
  });

  it('refuses a milestone without its month or over its limits', () => {
    expect(() => readPlanMilestone('titulo: X\n')).toThrow(/mes debe ser un mes/);
    expect(() => readPlanMilestone('titulo: X\nmes: 2026-13\n')).toThrow(/mes debe ser un mes/);
    expect(() => readPlanMilestone(`titulo: X\nmes: 2026-12\nnota: ${'x'.repeat(301)}\n`)).toThrow(/nota pasa de 300/);
    expect(() => readPlanMilestone(`titulo: ${'x'.repeat(121)}\nmes: 2026-12\n`)).toThrow(/titulo pasa de 120/);
  });
});

describe('writePlanTask', () => {
  it('writes a new task in the plan’s order, with who and where it came from on one line', () => {
    const raw = writePlanTask(null, {
      title: 'Ficha de Google Play',
      state: 'todo',
      owner: { kind: 'person', name: 'Jaime Rubio' },
      milestone: 'android-en-la-tienda',
      due: null,
      origin: { kind: 'app', messageId: null, by: 'Jaime Rubio', date: '2026-12-18', card: null },
      created: '2026-12-18',
    });
    expect(raw).toBe(
      'titulo: Ficha de Google Play\nestado: por-hacer\nquien: { persona: Jaime Rubio }\nhito: android-en-la-tienda\norigen: { tipo: app, por: Jaime Rubio, fecha: 2026-12-18 }\ncreada: 2026-12-18\n',
    );
  });

  it('changes only what it is given, keeping comments, order and keys it doesn’t know', () => {
    const raw = writePlanTask(TASK, { state: 'done', done: '2026-12-19', owner: { kind: 'person', name: 'Álvaro Pérez' }, notes: null });
    expect(raw).toContain('# Dirección lo sacó del audio de Álvaro\n');
    expect(raw).toContain('estado: hecha\nquien: { persona: Álvaro Pérez }\nhito: android-en-la-tienda\n');
    expect(raw).not.toContain('notas:');
    expect(raw).toMatch(/prioridad: alta\s+# a key Ghostaff doesn't know/);
    expect(raw.trimEnd().endsWith('hecha: 2026-12-19')).toBe(true);
    expect(readPlanTask(raw)).toMatchObject({ state: 'done', done: '2026-12-19', notes: null, milestone: 'android-en-la-tienda' });
  });

  it('takes a proposal’s mark away when it is accepted, and quotes a title that would read as something else', () => {
    const proposal = writePlanTask(null, { title: 'true', state: 'todo', proposal: true, doubt: 'No sé' });
    expect(proposal).toContain('propuesta: true\n');
    const accepted = writePlanTask(proposal, { proposal: false, doubt: null });
    expect(accepted).not.toMatch(/propuesta|duda/);
    expect(readPlanTask(accepted).title).toBe('true');
  });

  it('refuses a change that would leave a file it can’t read', () => {
    expect(() => writePlanTask(TASK, { title: 'x'.repeat(201) })).toThrow(/titulo pasa de 200/);
    expect(() => writePlanTask(null, { title: 'Sin estado' })).toThrow(/estado debe ser/);
    expect(() => writePlanTask('- a\n', { title: 'X' })).toThrow(/un mapa/);
  });
});

describe('a mirrored task’s `fuente`', () => {
  const source = { repo: 'ghostaff-ai/app', plan: 'plan-tab-v2', stage: 'ongoing' } as const;
  const line = 'fuente: { repo: ghostaff-ai/app, plan: plan-tab-v2, etapa: ongoing }\n';

  it('is written on one line and read back, and taken away with null', () => {
    const raw = writePlanTask(null, { title: 'Plan tab v2', state: 'doing', source });
    expect(raw).toBe(`titulo: Plan tab v2\nestado: en-marcha\n${line}`);
    expect(readPlanTask(raw).source).toEqual(source);
    expect(writePlanTask(raw, { state: 'done' })).toContain(line);
    expect(writePlanTask(raw, { source: { ...source, stage: 'retirado' } })).toContain('etapa: retirado }');
    expect(writePlanTask(raw, { source: null })).not.toContain('fuente');
  });
});

describe('writePlanMilestone', () => {
  it('closes a milestone and opens it again, writing `cerrado` only while it is', () => {
    const closed = writePlanMilestone(MILESTONE, { closed: true });
    expect(closed).toContain('cerrado: true');
    expect(readPlanMilestone(closed).closed).toBe(true);
    expect(writePlanMilestone(closed, { closed: false })).toBe(MILESTONE);
  });

  it('writes Dirección’s line, and takes it away', () => {
    const noted = writePlanMilestone(MILESTONE, { note: 'Llega justo.' });
    expect(readPlanMilestone(noted).note).toBe('Llega justo.');
    expect(readPlanMilestone(writePlanMilestone(noted, { note: null })).note).toBeNull();
  });
});

describe('ids and paths', () => {
  it('makes an id from a title, free among those taken', () => {
    expect(planIdFor('Ficha de Google Play', new Set(), 'tarea')).toBe('ficha-de-google-play');
    expect(planIdFor('Ficha de Google Play', new Set(['ficha-de-google-play', 'ficha-de-google-play-2']), 'tarea')).toBe('ficha-de-google-play-3');
    expect(planIdFor('¿¡!?', new Set(), 'tarea')).toBe('tarea');
    expect(planIdFor('x'.repeat(200), new Set(), 'tarea')).toHaveLength(72);
  });

  it('knows a milestone’s and a task’s file, and names one it can’t take', () => {
    expect(planFilePath('task', 'a')).toBe('plan/tareas/a.yaml');
    expect(planFilePath('milestone', 'b')).toBe('plan/hitos/b.yaml');
    expect(planFileOf('tareas/a.yaml')).toEqual({ kind: 'task', id: 'a' });
    expect(planFileOf('hitos/b.yaml')).toEqual({ kind: 'milestone', id: 'b' });
    expect(planFileOf('tareas/Mi Tarea.yaml')).toEqual({ kind: 'task', id: null });
    expect(planFileOf('README.md')).toBeNull();
    expect(planFileOf('tareas/viejas/a.yaml')).toBeNull();
    expect(planFileOf('tareas/a.yml')).toBeNull();
  });
});
