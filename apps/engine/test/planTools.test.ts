import type { Plan, PlanMilestone, PlanTask } from '@ghostaff/shared';
import { readPlanMilestone, readPlanTask, type SyncAgent } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import type { AgentAuthor, PlanMember } from '../src/plan';
import { BLOCK_PLAN, BLOCK_TASKS, openPlanLines, PLAN_PROPOSE_TOOL, PLAN_UPDATE_TOOL, planBlock, planToolLines, planTools, proposeToolSpec, readPlanBlock, readProposal, readTaskUpdate, updateToolSpec } from '../src/planTools';
import { fakeRepo } from './fakeMemory';
import { fakePlanStore } from './fixtures/fakePlan';

// What agents read of the plan and the tools they change it with (roadmap.md, PR 3).

const ORG = '10000000-0000-0000-0000-000000000001';
const AGENTS: SyncAgent[] = [
  { id: 'a-dir', slug: 'direccion', name: 'Dirección', ghost: 'base' },
  { id: 'a-dev', slug: 'desarrollo', name: 'Desarrollo', ghost: 'base' },
];
const MEMBERS: PlanMember[] = [{ userId: 'u-ana', name: 'Ana López' }];
const DIRECCION: AgentAuthor = { orgId: ORG, agentId: 'a-dir', slug: 'direccion', name: 'Dirección' };
const DESARROLLO: AgentAuthor = { orgId: ORG, agentId: 'a-dev', slug: 'desarrollo', name: 'Desarrollo' };
const NOW = new Date('2026-12-18T10:00:00Z');

const milestone = (p: Partial<PlanMilestone> & { id: string; title: string; month: string }): PlanMilestone => ({
  due: null,
  explanation: null,
  closed: false,
  note: null,
  proposal: false,
  proposedBy: null,
  doubt: null,
  origin: null,
  updatedAt: '2026-12-18T10:00:00Z',
  ...p,
});
const task = (p: Partial<PlanTask> & { id: string; title: string }): PlanTask => ({
  state: 'todo',
  owner: null,
  milestone: null,
  due: null,
  notes: null,
  proposal: false,
  proposedBy: null,
  doubt: null,
  origin: null,
  created: '2026-12-18',
  done: null,
  agentToldAt: null,
  source: null,
  phase: null,
  updatedAt: '2026-12-18T10:00:00Z',
  ...p,
});
const dev = { kind: 'agent' as const, agentId: 'a-dev', slug: 'desarrollo' };

describe('planBlock', () => {
  const plan: Plan = {
    milestones: [
      milestone({ id: 'android', title: 'Android en la tienda', month: '2026-12', due: '2026-12-24', note: 'Llega si la ficha está el viernes.' }),
      milestone({ id: 'clientes', title: 'Primeros 10 clientes', month: '2027-02' }),
      milestone({ id: 'viejo', title: 'Cerrado', month: '2026-11', closed: true }),
      milestone({ id: 'propuesto', title: 'Propuesto', month: '2026-12', proposal: true }),
    ],
    tasks: [
      task({ id: 'build', title: 'Build de Android', owner: dev, milestone: 'android', state: 'doing', due: '2026-12-20', notes: `Falta firmar.\n${'x'.repeat(400)}` }),
      task({ id: 'ficha', title: 'Ficha de Google Play', owner: { kind: 'person', userId: 'u-ana', name: 'Ana López' }, milestone: 'android', state: 'done' }),
      task({ id: 'iconos', title: 'Iconos', owner: dev, milestone: 'android' }),
      task({ id: 'hecha', title: 'Ya hecha', owner: dev, state: 'done' }),
      task({ id: 'idea', title: 'Una propuesta', owner: dev, proposal: true }),
    ],
  };

  it('tells the open milestones with their progress and open tasks, what waits in «Revisar», and the agent’s own tasks', () => {
    const block = planBlock(plan, 'a-dev');
    expect(block).toContain(
      [
        'Hitos abiertos, con sus tareas abiertas:',
        '- «Android en la tienda» [android], diciembre 2026, para el 24 dic: 1 de 3 hechas. Nota de Dirección: «Llega si la ficha está el viernes.».',
        '  - «Build de Android»: en marcha, de desarrollo, para el 20 dic.',
        '  - «Iconos»: por hacer, de desarrollo.',
        '- «Primeros 10 clientes» [clientes], febrero 2027: sin tareas aún.',
        '- «Propuesto» [propuesto], diciembre 2026: propuesto, espera en «Revisar».',
        'Otras tareas abiertas:',
        '- «Una propuesta»: propuesta, espera en «Revisar», de desarrollo.',
      ].join('\n'),
    );
    expect(block).not.toContain('Cerrado');
    // In progress first; the notes on one line, cut.
    expect(block).toMatch(/Tus tareas abiertas:\n- \[build\] «Build de Android»: en marcha, para el 20 dic, del hito «Android en la tienda»\. Notas: Falta firmar\. x+…\n- \[iconos\] «Iconos»: por hacer, del hito «Android en la tienda»\.$/);
    // What is done is not open.
    expect(block).not.toContain('Ya hecha');
    expect(block).not.toContain('Ficha de Google Play');
  });

  it('shows the whole open plan as both proposers see it: Jaime’s legal example, waiting in «Revisar»', () => {
    const legal: Plan = {
      milestones: [milestone({ id: 'base-legal', title: 'Base legal', month: '2027-01', proposal: true })],
      tasks: [
        task({ id: 'asesoria', title: 'Asesoría legal: contratarla y firmar los términos', milestone: 'base-legal', proposal: true }),
        task({ id: 'guia', title: 'Preparar guía legal para los organizadores', milestone: 'base-legal', proposal: true }),
        task({ id: 'logo', title: 'Diseñar el logo', owner: { kind: 'person', userId: null, name: 'Jaime' }, milestone: 'cerrado' }),
      ],
    };
    expect(openPlanLines(legal, BLOCK_PLAN)).toEqual([
      'Hitos abiertos, con sus tareas abiertas:',
      '- «Base legal» [base-legal], enero 2027: propuesto, espera en «Revisar».',
      '  - «Asesoría legal: contratarla y firmar los términos»: propuesta, espera en «Revisar».',
      '  - «Preparar guía legal para los organizadores»: propuesta, espera en «Revisar».',
      'Otras tareas abiertas:',
      '- «Diseñar el logo»: por hacer, de Jaime.',
    ]);
    expect(openPlanLines({ milestones: [], tasks: [] }, BLOCK_PLAN)).toEqual([]);
  });

  it('keeps the open plan within its caps, saying how many more', () => {
    const many: Plan = {
      milestones: Array.from({ length: BLOCK_PLAN.milestones + 2 }, (_, i) => milestone({ id: `h${i}`, title: `Hito ${i}`, month: '2027-01' })),
      tasks: Array.from({ length: BLOCK_PLAN.perMilestone + 3 }, (_, i) => task({ id: `t${i}`, title: `Tarea ${String(i).padStart(2, '0')}`, milestone: 'h0' })),
    };
    const lines = openPlanLines(many, BLOCK_PLAN);
    expect(lines.filter((l) => l.startsWith('  - «Tarea'))).toHaveLength(BLOCK_PLAN.perMilestone);
    expect(lines).toContain('  - …y 3 más.');
    expect(lines.filter((l) => l.startsWith('- «Hito'))).toHaveLength(BLOCK_PLAN.milestones);
    expect(lines).toContain('- …y 2 hitos más.');
    const flat: Plan = { milestones: [], tasks: Array.from({ length: BLOCK_PLAN.tasks + 5 }, (_, i) => task({ id: `t${i}`, title: `Tarea ${i}` })) };
    expect(openPlanLines(flat, BLOCK_PLAN).filter((l) => l.startsWith('- «Tarea'))).toHaveLength(BLOCK_PLAN.tasks);
    expect(openPlanLines(flat, BLOCK_PLAN).at(-1)).toBe('- …y 5 más.');
  });

  it('is only the milestones for an agent without tasks, and empty with no plan', () => {
    expect(planBlock(plan, 'a-dir')).not.toContain('Tus tareas');
    expect(planBlock({ milestones: [], tasks: [] }, 'a-dev')).toBe('');
    expect(planBlock({ milestones: [plan.milestones[2]!], tasks: [plan.tasks[3]!] }, 'a-dev')).toBe('');
  });

  it('stays small: past the cap, it says how many more', () => {
    const many: Plan = { milestones: [], tasks: Array.from({ length: BLOCK_TASKS + 3 }, (_, i) => task({ id: `t${i}`, title: `Tarea ${i}`, owner: dev })) };
    const block = planBlock(many, 'a-dev');
    expect(block.match(/^- \[t/gm)).toHaveLength(BLOCK_TASKS);
    expect(block).toContain('- …y 3 tareas más.');
  });

  it('costs the turn the block, not the turn, when the plan can’t be read', async () => {
    expect(await readPlanBlock({ read: async () => Promise.reject(new Error('db down')) }, ORG, 'a-dev')).toBe('');
  });

  it('tells the proposer to look at the plan, merge one piece of work, group under a milestone, and name an owner only when sure', () => {
    const said = proposeToolSpec(false).description;
    expect(said).toContain('mira el plan que tienes arriba');
    expect(said).toContain('«Asesoría legal: contratarla y firmar los términos»');
    expect(said).toContain('tres o más');
    expect(said).toContain('«que lo haga Marketing»');
    expect(said).toContain('Ante la duda, sin dueño');
    expect(planToolLines((t) => t, false).join(' ')).toContain('no repitas lo que ya está o espera en «Revisar»');
  });

  it('tells the agent that a task from code closes on its own', () => {
    expect(updateToolSpec().description).toContain('Las tareas que vienen del código se cierran solas cuando su código llega a beta: en ellas solo apuntas.');
  });

  it('names the tools as the agent calls them, and the milestone’s line only to the main agent', () => {
    expect(planToolLines((t) => `mcp__ghostaff__${t}`, false).join(' ')).toContain('mcp__ghostaff__actualizar_tarea');
    expect(planToolLines((t) => t, false).join(' ')).not.toContain('nota_hito');
    expect(planToolLines((t) => t, true).join(' ')).toContain('nota_hito');
  });
});

describe('reading the tools’ input', () => {
  it('takes proposals with their origin, today when no day is given', () => {
    expect(
      readProposal(
        {
          hitos: [{ titulo: 'Android en la tienda', mes: '2026-12', origen: { tipo: 'audio', por: 'Álvaro', mensaje: 'no-es-un-id' } }],
          tareas: [{ titulo: 'Subir la ficha', persona: 'Ana López', hito: 'Android en la tienda', duda: 'Dijo «igual».', origen: { tipo: 'mensaje', fecha: '2026-12-17' } }],
        },
        '2026-12-18',
        false,
      ),
    ).toEqual({
      milestones: [{ title: 'Android en la tienda', month: '2026-12', due: null, explanation: null, doubt: null, origin: { kind: 'audio', messageId: null, by: 'Álvaro', date: '2026-12-18' } }],
      tasks: [
        {
          title: 'Subir la ficha',
          owner: { kind: 'person', name: 'Ana López' },
          milestone: 'Android en la tienda',
          due: null,
          notes: null,
          doubt: 'Dijo «igual».',
          origin: { kind: 'message', messageId: null, by: null, date: '2026-12-17' },
        },
      ],
      note: null,
    });
  });

  it('refuses, in Spanish, what it can’t take', () => {
    expect(() => readProposal({}, '2026-12-18', false)).toThrow('No hay nada que proponer');
    expect(() => readProposal({ tareas: [{ titulo: 'A' }] }, '2026-12-18', false)).toThrow('falta `origen`');
    expect(() => readProposal({ tareas: [{ titulo: 'A', origen: { tipo: 'trello' } }] }, '2026-12-18', false)).toThrow('audio o mensaje');
    expect(() => readProposal({ tareas: [{ titulo: 'A', agente: 'x', persona: 'y', origen: { tipo: 'audio' } }] }, '2026-12-18', false)).toThrow('no de los dos');
    expect(() => readProposal({ nota_hito: { hito: 'android', nota: 'Bien' } }, '2026-12-18', false)).toThrow('Solo el agente principal');
    expect(readProposal({ nota_hito: { hito: 'android', nota: '' } }, '2026-12-18', true).note).toEqual({ milestone: 'android', note: null });
  });

  it('takes a task’s change in the file’s words', () => {
    expect(readTaskUpdate({ tarea: 'build', estado: 'hecha', apunta: 'Subida.' })).toEqual({ id: 'build', change: { state: 'done', addNote: 'Subida.' } });
    expect(readTaskUpdate({ tarea: 'build', notas: '  ' })).toEqual({ id: 'build', change: { notes: null } });
    expect(() => readTaskUpdate({ tarea: 'build', estado: 'atascada' })).toThrow('por-hacer, en-marcha, hecha');
    expect(() => readTaskUpdate({ tarea: 'build' })).toThrow('Di qué cambias');
  });
});

describe('the plan’s tools', () => {
  function setup(files: Record<string, string> = {}) {
    const r = fakeRepo(files);
    const db = fakePlanStore(AGENTS, MEMBERS);
    const deps = { store: db.store, read: db.read, now: () => NOW };
    return { ...r, ...db, deps };
  }
  const BUILD = 'titulo: Build\nestado: por-hacer\nquien: { agente: desarrollo }\n';

  it('proposes milestones and tasks, signed by the agent, as proposals a person accepts', async () => {
    const s = setup();
    const tools = planTools(s.deps, s.repo, DESARROLLO, false);
    expect(tools.specs.map((x) => x.name)).toEqual([PLAN_PROPOSE_TOOL, PLAN_UPDATE_TOOL]);
    expect(JSON.stringify(tools.specs[0])).not.toContain('nota_hito');
    expect(tools.writes(PLAN_PROPOSE_TOOL)).toBe(false);
    const out = await tools.run(PLAN_PROPOSE_TOOL, {
      hitos: [{ titulo: 'Android en la tienda', mes: '2026-12', origen: { tipo: 'audio', por: 'Álvaro' } }],
      tareas: [{ titulo: 'Firmar la build', agente: 'desarrollo', hito: 'Android en la tienda', origen: { tipo: 'mensaje', por: 'Ana López' } }],
    });
    expect(out).toEqual({ isError: false, content: expect.stringContaining('Propuesto: hito android-en-la-tienda, tarea firmar-la-build') });
    expect(readPlanMilestone(s.state.files['plan/hitos/android-en-la-tienda.yaml']!)).toMatchObject({ proposal: true, proposedBy: 'Desarrollo', origin: { kind: 'audio', by: 'Álvaro', date: '2026-12-18' } });
    expect(readPlanTask(s.state.files['plan/tareas/firmar-la-build.yaml']!)).toMatchObject({
      proposal: true,
      proposedBy: 'Desarrollo',
      owner: { kind: 'agent', slug: 'desarrollo' },
      milestone: 'android-en-la-tienda',
      origin: { kind: 'message', by: 'Ana López' },
    });
    expect(s.state.commits.at(-1)!.message).toBe('plan: Desarrollo propone «Android en la tienda» y «Firmar la build»');
    // Projected at once: the app sees them.
    expect(s.tasks.get('firmar-la-build')).toMatchObject({ proposal: true, agentId: 'a-dev' });
  });

  it('answers what the plan refuses with its reason, in Spanish, as the tool’s error', async () => {
    const s = setup({ 'plan/tareas/build.yaml': BUILD, 'plan/tareas/otra.yaml': 'titulo: Otra\nestado: por-hacer\nquien: { agente: direccion }\n' });
    const tools = planTools(s.deps, s.repo, DESARROLLO, false);
    expect(await tools.run(PLAN_UPDATE_TOOL, { tarea: 'otra', estado: 'hecha' })).toEqual({ isError: true, content: '«Otra» no es una tarea tuya.' });
    expect(await tools.run(PLAN_PROPOSE_TOOL, { tareas: [{ titulo: 'X', agente: 'legal', origen: { tipo: 'audio' } }] })).toEqual({
      isError: true,
      content: 'No hay ningún agente con la carpeta «legal».',
    });
    expect(await tools.run(PLAN_UPDATE_TOOL, { tarea: 'build' })).toEqual({ isError: true, content: 'Di qué cambias: `estado`, `apunta` o `notas`.' });
    expect(s.state.commits).toEqual([]);
  });

  it('moves its own task and adds a dated line to its notes; full notes are refused', async () => {
    const s = setup({ 'plan/tareas/build.yaml': `${BUILD}notas: Empezada.\n` });
    const tools = planTools(s.deps, s.repo, DESARROLLO, false);
    expect(await tools.run(PLAN_UPDATE_TOOL, { tarea: 'build', estado: 'en-marcha', apunta: 'Firmada  la\nbuild.' })).toEqual({ isError: false, content: 'Guardado en la tarea build: en marcha.' });
    expect(readPlanTask(s.state.files['plan/tareas/build.yaml']!)).toMatchObject({ state: 'doing', notes: 'Empezada.\n2026-12-18: Firmada la build.' });
    await tools.run(PLAN_UPDATE_TOOL, { tarea: 'build', estado: 'hecha' });
    expect(readPlanTask(s.state.files['plan/tareas/build.yaml']!)).toMatchObject({ state: 'done', done: '2026-12-18' });

    await tools.run(PLAN_UPDATE_TOOL, { tarea: 'build', notas: 'x'.repeat(1990) });
    const full = await tools.run(PLAN_UPDATE_TOOL, { tarea: 'build', apunta: 'Una más.' });
    expect(full).toEqual({ isError: true, content: expect.stringContaining('pasarían de 2000 caracteres') });
  });

  it('lets only the main agent write its line on a milestone, alone or on one it proposes now', async () => {
    const s = setup({ 'plan/hitos/android.yaml': 'titulo: Android\nmes: 2026-12\n' });
    const main = planTools(s.deps, s.repo, DIRECCION, true);
    expect(JSON.stringify(main.specs[0])).toContain('nota_hito');
    expect(await main.run(PLAN_PROPOSE_TOOL, { nota_hito: { hito: 'android', nota: 'Llega si firmamos el lunes.' } })).toEqual({ isError: false, content: 'Nota escrita en el hito android.' });
    expect(readPlanMilestone(s.state.files['plan/hitos/android.yaml']!).note).toBe('Llega si firmamos el lunes.');
    await main.run(PLAN_PROPOSE_TOOL, { hitos: [{ titulo: 'iOS', mes: '2027-01', origen: { tipo: 'audio' } }], nota_hito: { hito: 'iOS', nota: 'Depende de Apple.' } });
    expect(readPlanMilestone(s.state.files['plan/hitos/ios.yaml']!)).toMatchObject({ proposal: true, note: 'Depende de Apple.' });

    const other = planTools(s.deps, s.repo, DESARROLLO, false);
    expect(await other.run(PLAN_PROPOSE_TOOL, { nota_hito: { hito: 'android', nota: 'No.' } })).toEqual({ isError: true, content: 'Solo el agente principal escribe la nota de un hito.' });
    expect(readPlanMilestone(s.state.files['plan/hitos/android.yaml']!).note).toBe('Llega si firmamos el lunes.');
  });

  it('settles where a note goes before writing anything: the record’s id first, then a title proposed now', async () => {
    const s = setup({ 'plan/hitos/ios.yaml': 'titulo: La app de iOS\nmes: 2027-01\n' });
    const main = planTools(s.deps, s.repo, DIRECCION, true);
    const unknown = await main.run(PLAN_PROPOSE_TOOL, { tareas: [{ titulo: 'Probar', origen: { tipo: 'audio' } }], nota_hito: { hito: 'no-existe', nota: 'Bien.' } });
    expect(unknown).toEqual({ isError: true, content: 'No hay ningún hito «no-existe»: da el id de uno del plan, o el título de uno que propones ahora.' });
    expect(s.state.commits).toEqual([]);

    // «iOS» proposed now takes `ios-2`; the note named `ios`, the record's.
    await main.run(PLAN_PROPOSE_TOOL, { hitos: [{ titulo: 'iOS', mes: '2027-02', origen: { tipo: 'audio' } }], tareas: [{ titulo: 'Probar', hito: 'ios', origen: { tipo: 'audio' } }], nota_hito: { hito: 'ios', nota: 'Va bien.' } });
    expect(readPlanMilestone(s.state.files['plan/hitos/ios.yaml']!).note).toBe('Va bien.');
    expect(readPlanMilestone(s.state.files['plan/hitos/ios-2.yaml']!).note).toBeNull();
    expect(readPlanTask(s.state.files['plan/tareas/probar.yaml']!).milestone).toBe('ios');
  });

  it('tells the agent what it didn’t write for repeating the plan, so it doesn’t try again', async () => {
    const s = setup({ 'plan/tareas/build.yaml': BUILD, 'plan/hitos/base-legal.yaml': 'titulo: Base legal\nmes: 2027-01\npropuesta: true\n' });
    const tools = planTools(s.deps, s.repo, DIRECCION, true);
    // Projected, as the record's files are once synced: what the proposals are checked against.
    await tools.run(PLAN_PROPOSE_TOOL, { tareas: [{ titulo: 'Contratar asesoría legal', origen: { tipo: 'audio' } }] });
    const out = await tools.run(PLAN_PROPOSE_TOOL, {
      hitos: [{ titulo: 'La base legal', mes: '2027-01', origen: { tipo: 'audio' } }],
      tareas: [
        { titulo: 'Contratar una asesoría legal', origen: { tipo: 'audio' } },
        { titulo: 'Preparar guía legal para los organizadores', hito: 'La base legal', origen: { tipo: 'audio' } },
        { titulo: 'Preparar la guía legal para organizadores', origen: { tipo: 'audio' } },
      ],
      nota_hito: { hito: 'La base legal', nota: 'Depende del abogado.' },
    });
    expect(out.isError).toBe(false);
    expect(out.content).toContain('Propuesto: tarea preparar-guia-legal-para-los-organizadores.');
    expect(out.content).toContain('«La base legal» (hito) repite «Base legal» [base-legal], que ya espera en «Revisar»');
    expect(out.content).toContain('«Contratar una asesoría legal» (tarea) repite «Contratar asesoría legal» [contratar-asesoria-legal], que ya espera en «Revisar»');
    expect(out.content).toContain('«Preparar la guía legal para organizadores» (tarea) repite «Preparar guía legal para los organizadores», de esta misma llamada');
    expect(out.content).toContain('No lo vuelvas a proponer.');
    // The task and the note go to the milestone the dropped one repeats.
    expect(readPlanTask(s.state.files['plan/tareas/preparar-guia-legal-para-los-organizadores.yaml']!).milestone).toBe('base-legal');
    expect(readPlanMilestone(s.state.files['plan/hitos/base-legal.yaml']!).note).toBe('Depende del abogado.');

    const nothing = await tools.run(PLAN_PROPOSE_TOOL, { tareas: [{ titulo: 'contratar asesoria legal', origen: { tipo: 'audio' } }] });
    expect(nothing).toEqual({ isError: false, content: expect.stringMatching(/^Nada propuesto: «contratar asesoria legal» \(tarea\) repite/) });
  });

  it('throws what it can’t answer for: the record failing is not the agent’s to fix', async () => {
    const s = setup({ 'plan/tareas/build.yaml': BUILD });
    s.repo.head = async () => Promise.reject(new Error('forgejo down'));
    await expect(planTools(s.deps, s.repo, DESARROLLO, false).run(PLAN_UPDATE_TOOL, { tarea: 'build', estado: 'hecha' })).rejects.toThrow('forgejo down');
  });
});
