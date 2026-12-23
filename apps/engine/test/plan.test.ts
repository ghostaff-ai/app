import type { SyncAgent } from '@ghostaff/shared/record';
import { readPlanMilestone, readPlanTask } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { ChatStore, Level } from '../src/chat';
import { gitBlobSha } from '../src/memory';
import {
  type AgentAuthor,
  answerProposals,
  createMilestone,
  createTask,
  deleteTask,
  importTrello,
  parseMilestonePatch,
  parseNewTask,
  parseProposalAnswer,
  parseTaskPatch,
  type AgentPlanDeps,
  type PersonAuthor,
  type PlanMember,
  PlanRefusal,
  projectPlan,
  proposePlan,
  setMilestoneNote,
  startTasks,
  updateMilestone,
  updateOwnTask,
  updateTask,
} from '../src/plan';
import type { RecordRepo } from '../src/recordSync';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';
import { fakeRepo } from './fakeMemory';
import { fakePlanStore } from './fixtures/fakePlan';

// The organisation's plan (docs/decisions/roadmap.md, PR 1): its record's files into the database, and
// each change a person or an agent makes, committed signed and projected at once.

const ORG = '10000000-0000-0000-0000-000000000001';
/** An agent by a real id, as the routes take one. */
const SOPORTE = '30000000-0000-0000-0000-000000000001';
const AGENTS: SyncAgent[] = [
  { id: 'a-dev', slug: 'desarrollo', name: 'Desarrollo', ghost: 'base' },
  { id: 'a-mkt', slug: 'marketing', name: 'Marketing', ghost: 'base' },
  { id: 'a-new', slug: null, name: 'Nuevo', ghost: 'base' },
  { id: SOPORTE, slug: 'soporte', name: 'Soporte', ghost: 'base' },
];
const MEMBERS: PlanMember[] = [
  { userId: 'u-ana', name: 'Ana López' },
  { userId: 'u-alv', name: 'Álvaro Pérez' },
  { userId: 'u-s1', name: 'Sam' },
  { userId: 'u-s2', name: 'sam' },
];
/** Ana may talk to Desarrollo, not to Marketing. */
const ANA: PersonAuthor = { orgId: ORG, userId: 'u-ana', name: 'Ana López', mayGive: async (id) => id === 'a-dev' };
const DIRECCION: AgentAuthor = { orgId: ORG, agentId: 'a-dir', slug: 'direccion', name: 'Dirección' };
const DESARROLLO: AgentAuthor = { orgId: ORG, agentId: 'a-dev', slug: 'desarrollo', name: 'Desarrollo' };

const ANDROID = 'titulo: Android en la tienda\nmes: 2026-12\n';
const FICHA = '# a person wrote this\ntitulo: Ficha de Google Play\nestado: por-hacer\nhito: android-en-la-tienda\nprioridad: alta\n';
const BUILD = 'titulo: Build\nestado: en-marcha\nquien: { agente: desarrollo }\nhito: android-en-la-tienda\n';
const PROPOSED = 'titulo: Llamar a la gestoría\nestado: por-hacer\nquien: { persona: alvaro perez }\npropuesta: true\npropone: Dirección\nduda: Lo dijo con un «igual».\n';

/** The database's two tables in memory, kept as applyPlan writes them. */
const planStore = () => fakePlanStore(AGENTS, MEMBERS);

const NOW = new Date('2026-12-18T23:30:00Z'); // already the 19th in Madrid

function setup(files: Record<string, string> = {}) {
  const r = fakeRepo(files);
  const db = planStore();
  const deps: AgentPlanDeps = { store: db.store, read: db.read, now: () => NOW };
  return { ...r, ...db, deps };
}

const TASKS = 'plan/tareas';
const MILESTONES = 'plan/hitos';

describe('projectPlan', () => {
  it('reads milestones and tasks into rows, each owner resolved to the agent or the one member it names', async () => {
    const s = setup({ [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID, [`${TASKS}/build.yaml`]: BUILD, [`${TASKS}/gestoria.yaml`]: PROPOSED, 'plan/README.md': '# El plan' });
    const notes = await projectPlan(s.store, s.repo, ORG, (await s.repo.head()).sha);
    expect(notes).toEqual(['plan: 1 milestones and 2 tasks read, 0 gone']);
    expect(s.milestones.get('android-en-la-tienda')).toMatchObject({ title: 'Android en la tienda', month: '2026-12', sha: gitBlobSha(ANDROID) });
    expect(s.tasks.get('build')).toMatchObject({ state: 'doing', owner: { kind: 'agent', slug: 'desarrollo' }, agentId: 'a-dev', personId: null });
    // Accents and case aside, the name is Álvaro's.
    expect(s.tasks.get('gestoria')).toMatchObject({ proposal: true, owner: { kind: 'person', name: 'alvaro perez' }, agentId: null, personId: 'u-alv' });
  });

  it('resolves no member when two share the name, nor an agent without that folder', async () => {
    const s = setup({ [`${TASKS}/a.yaml`]: 'titulo: A\nestado: por-hacer\nquien: { persona: Sam }\n', [`${TASKS}/b.yaml`]: 'titulo: B\nestado: por-hacer\nquien: { agente: legal }\n' });
    await projectPlan(s.store, s.repo, ORG, 'x');
    expect(s.tasks.get('a')).toMatchObject({ personId: null, agentId: null });
    expect(s.tasks.get('b')).toMatchObject({ owner: { kind: 'agent', slug: 'legal' }, agentId: null });
  });

  it('reads a file again only when its blob changed, and removes the rows whose file went', async () => {
    const s = setup({ [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID, [`${TASKS}/build.yaml`]: BUILD, [`${TASKS}/ficha.yaml`]: FICHA });
    await projectPlan(s.store, s.repo, ORG, 'x');
    expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual([]);
    expect(s.applied).toHaveLength(1);
    delete s.state.files[`${TASKS}/ficha.yaml`];
    s.state.files[`${TASKS}/build.yaml`] = BUILD.replace('en-marcha', 'hecha');
    expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual(['plan: 0 milestones and 1 tasks read, 1 gone']);
    expect(s.applied[1]!.tasks.map((t) => t.recordId)).toEqual(['build']);
    expect(s.applied[1]!.goneTasks).toEqual(['ficha']);
    expect(s.tasks.get('build')!.state).toBe('done');
  });

  it('names a file it can’t read and keeps the row it had; the others still show', async () => {
    const s = setup({ [`${TASKS}/build.yaml`]: BUILD, [`${TASKS}/ficha.yaml`]: FICHA });
    await projectPlan(s.store, s.repo, ORG, 'x');
    s.state.files[`${TASKS}/build.yaml`] = 'titulo: Build\nestado: atascada\n';
    s.state.files[`${TASKS}/Mi Tarea.yaml`] = FICHA;
    const notes = await projectPlan(s.store, s.repo, ORG, 'x');
    expect(notes).toEqual([
      expect.stringMatching(/^plan\/tareas\/build\.yaml: not read \(estado debe ser/),
      expect.stringMatching(/^plan\/tareas\/Mi Tarea\.yaml: not read \(its name is no id/),
    ]);
    expect(s.tasks.get('build')!.state).toBe('doing');
    expect(s.tasks.has('ficha')).toBe(true);
  });

  it('resolves an owner again when the agents or members change, without reading the file', async () => {
    const s = setup({ [`${TASKS}/b.yaml`]: 'titulo: B\nestado: por-hacer\nquien: { agente: legal }\n' });
    await projectPlan(s.store, s.repo, ORG, 'x');
    AGENTS.push({ id: 'a-legal', slug: 'legal', name: 'Legal', ghost: 'base' });
    try {
      const notes = await projectPlan(s.store, s.repo, ORG, 'x');
      expect(notes).toEqual(['plan: 0 milestones and 0 tasks read, 0 gone, 1 owners resolved again']);
      expect(s.applied[1]!.owners).toEqual([{ recordId: 'b', agentId: 'a-legal', personId: null }]);
      expect(s.tasks.get('b')!.agentId).toBe('a-legal');
    } finally {
      AGENTS.pop();
    }
  });

  describe('a task that mirrors a plan of the code, held once per repo and plan', () => {
    const mirroring = (title: string, plan = 'tablero') => `titulo: ${title}\nestado: en-marcha\nfuente: { repo: ghostaff-ai/app, plan: ${plan}, etapa: ongoing }\n`;

    it('moves its row to the file it was renamed to', async () => {
      const s = setup({ [`${TASKS}/tablero.yaml`]: mirroring('Tablero') });
      await projectPlan(s.store, s.repo, ORG, 'x');
      s.state.files[`${TASKS}/el-tablero.yaml`] = s.state.files[`${TASKS}/tablero.yaml`]!;
      delete s.state.files[`${TASKS}/tablero.yaml`];
      expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual(['plan: 0 milestones and 1 tasks read, 1 gone']);
      expect([...s.tasks.keys()]).toEqual(['el-tablero']);
      expect(s.tasks.get('el-tablero')!.source).toEqual({ repo: 'ghostaff-ai/app', plan: 'tablero', stage: 'ongoing' });
    });

    it('keeps the file whose row mirrors the plan already, and names a second one it does not read', async () => {
      const s = setup({ [`${TASKS}/tablero.yaml`]: mirroring('Tablero') });
      await projectPlan(s.store, s.repo, ORG, 'x');
      s.state.files[`${TASKS}/a-tablero.yaml`] = mirroring('Otro tablero');
      s.state.files[`${TASKS}/ficha.yaml`] = FICHA;
      expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual([
        'plan: 0 milestones and 1 tasks read, 0 gone',
        'plan/tareas/a-tablero.yaml: not read (another task mirrors ghostaff-ai/app tablero)',
      ]);
      expect(s.tasks.get('tablero')!.title).toBe('Tablero');
      expect(s.tasks.has('a-tablero')).toBe(false);
      expect(s.tasks.has('ficha')).toBe(true);
    });

    it('keeps the plan with its row while that row’s file can’t be read, and frees it once that file names another', async () => {
      const s = setup({ [`${TASKS}/tablero.yaml`]: mirroring('Tablero') });
      await projectPlan(s.store, s.repo, ORG, 'x');
      s.state.files[`${TASKS}/tablero.yaml`] = 'titulo: Tablero\nestado: atascada\n';
      s.state.files[`${TASKS}/a-tablero.yaml`] = mirroring('Otro tablero');
      expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual([
        expect.stringMatching(/^plan\/tareas\/tablero\.yaml: not read \(estado debe ser/),
        'plan/tareas/a-tablero.yaml: not read (another task mirrors ghostaff-ai/app tablero)',
      ]);
      expect([...s.tasks.keys()]).toEqual(['tablero']);
      // The row lets the plan go when its file does; the other file takes it from the next projection.
      s.state.files[`${TASKS}/tablero.yaml`] = mirroring('Tablero', 'otro');
      expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual(['plan: 0 milestones and 1 tasks read, 0 gone', 'plan/tareas/a-tablero.yaml: not read (another task mirrors ghostaff-ai/app tablero)']);
      expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual(['plan: 0 milestones and 1 tasks read, 0 gone']);
      expect([...s.tasks.values()].map((t) => [t.recordId, t.source!.plan])).toEqual([
        ['tablero', 'otro'],
        ['a-tablero', 'tablero'],
      ]);
    });

    it('keeps the lowest id of two new files that mirror one plan, and still reads a changed one that holds it', async () => {
      const s = setup({ [`${TASKS}/b-tablero.yaml`]: mirroring('B'), [`${TASKS}/a-tablero.yaml`]: mirroring('A') });
      expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual(['plan: 0 milestones and 1 tasks read, 0 gone', 'plan/tareas/b-tablero.yaml: not read (another task mirrors ghostaff-ai/app tablero)']);
      expect([...s.tasks.keys()]).toEqual(['a-tablero']);
      // The one holding the plan changes; the other still waits.
      s.state.files[`${TASKS}/a-tablero.yaml`] = mirroring('A de nuevo');
      expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual(['plan: 0 milestones and 1 tasks read, 0 gone', 'plan/tareas/b-tablero.yaml: not read (another task mirrors ghostaff-ai/app tablero)']);
      expect(s.tasks.get('a-tablero')!.title).toBe('A de nuevo');
      // Once it is gone, the other file takes the plan.
      delete s.state.files[`${TASKS}/a-tablero.yaml`];
      expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual(['plan: 0 milestones and 1 tasks read, 1 gone']);
      expect([...s.tasks.values()].map((t) => [t.recordId, t.title])).toEqual([['b-tablero', 'B']]);
    });
  });

  it('does nothing with no plan at all', async () => {
    const s = setup({ 'por-decidir/x.yaml': 'x' });
    expect(await projectPlan(s.store, s.repo, ORG, 'x')).toEqual([]);
    expect(s.applied).toEqual([]);
  });
});

describe('a person’s changes', () => {
  it('writes a new task signed with who wrote it, on the Madrid day, and shows it at once', async () => {
    const s = setup({ [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID });
    expect(await createTask(s.deps, s.repo, ANA, { title: 'Ficha de Google Play', milestone: 'android-en-la-tienda', owner: { kind: 'agent', agentId: 'a-dev' } })).toEqual({ id: 'ficha-de-google-play' });
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Ana López añade «Ficha de Google Play» para Desarrollo']);
    expect(readPlanTask(s.state.files[`${TASKS}/ficha-de-google-play.yaml`]!)).toMatchObject({
      state: 'todo',
      owner: { kind: 'agent', slug: 'desarrollo' },
      milestone: 'android-en-la-tienda',
      created: '2026-12-19',
      origin: { kind: 'app', by: 'Ana López', date: '2026-12-19' },
      done: null,
    });
    expect(s.tasks.get('ficha-de-google-play')).toMatchObject({ agentId: 'a-dev', state: 'todo' });
  });

  it('takes the next free id, and writes `hecha` for a task written as done', async () => {
    const s = setup({ [`${TASKS}/ficha.yaml`]: FICHA, [`${TASKS}/ficha-2.yaml`]: FICHA });
    expect(await createTask(s.deps, s.repo, ANA, { title: 'Ficha', state: 'done', owner: { kind: 'person', userId: 'u-alv' } })).toEqual({ id: 'ficha-3' });
    expect(readPlanTask(s.state.files[`${TASKS}/ficha-3.yaml`]!)).toMatchObject({ state: 'done', done: '2026-12-19', owner: { kind: 'person', name: 'Álvaro Pérez' } });
    expect(s.state.commits[0]!.message).toBe('plan: Ana López añade «Ficha» para Álvaro Pérez');
  });

  it('refuses an owner or a milestone that isn’t there, and a task for an agent the person may not talk to', async () => {
    const s = setup();
    const refused = async (work: Promise<unknown>, code: string) => expect(work).rejects.toMatchObject({ code });
    await refused(createTask(s.deps, s.repo, ANA, { title: 'X', milestone: 'nada' }), 'no_milestone');
    await refused(createTask(s.deps, s.repo, ANA, { title: 'X', owner: { kind: 'agent', agentId: 'a-otra' } }), 'no_agent');
    await refused(createTask(s.deps, s.repo, ANA, { title: 'X', owner: { kind: 'agent', agentId: 'a-new' } }), 'agent_without_folder');
    await refused(createTask(s.deps, s.repo, ANA, { title: 'X', owner: { kind: 'person', userId: 'u-otra' } }), 'no_member');
    await expect(createTask(s.deps, s.repo, ANA, { title: 'X', owner: { kind: 'agent', agentId: 'a-mkt' } })).rejects.toThrow('No puedes darle tareas a Marketing');
    expect(s.state.commits).toEqual([]);
  });

  it('moves a task, setting the day it was done and keeping what the file had that Ghostaff doesn’t know', async () => {
    const s = setup({ [`${TASKS}/ficha.yaml`]: FICHA });
    await updateTask(s.deps, s.repo, ANA, 'ficha', { state: 'doing' });
    await updateTask(s.deps, s.repo, ANA, 'ficha', { state: 'done' });
    expect(readPlanTask(s.state.files[`${TASKS}/ficha.yaml`]!)).toMatchObject({ state: 'done', done: '2026-12-19' });
    await updateTask(s.deps, s.repo, ANA, 'ficha', { state: 'todo', notes: 'Falta la captura.' });
    const raw = s.state.files[`${TASKS}/ficha.yaml`]!;
    expect(raw.startsWith('# a person wrote this\n')).toBe(true);
    expect(raw).toContain('prioridad: alta');
    expect(readPlanTask(raw)).toMatchObject({ state: 'todo', done: null, notes: 'Falta la captura.' });
    expect(s.state.commits.map((c) => c.message)).toEqual([
      'plan: Ana López mueve «Ficha de Google Play» a en marcha',
      'plan: Ana López mueve «Ficha de Google Play» a hecha',
      'plan: Ana López mueve «Ficha de Google Play» a por hacer',
    ]);
    expect(s.tasks.get('ficha')!.state).toBe('todo');
  });

  it('puts back the day a task was done when «Deshacer» says it, and never a day still to come', async () => {
    const s = setup({ [`${TASKS}/ficha.yaml`]: 'titulo: Ficha\nestado: hecha\nhecha: 2026-12-09\n' });
    await updateTask(s.deps, s.repo, ANA, 'ficha', { state: 'todo' });
    await updateTask(s.deps, s.repo, ANA, 'ficha', { state: 'done', done: '2026-12-09' });
    expect(readPlanTask(s.state.files[`${TASKS}/ficha.yaml`]!)).toMatchObject({ state: 'done', done: '2026-12-09' });
    await updateTask(s.deps, s.repo, ANA, 'ficha', { state: 'todo' });
    await expect(updateTask(s.deps, s.repo, ANA, 'ficha', { state: 'done', done: '2026-12-20' })).rejects.toMatchObject({ code: 'bad_done', status: 400 });
    expect(readPlanTask(s.state.files[`${TASKS}/ficha.yaml`]!)).toMatchObject({ state: 'todo', done: null });
  });

  it('gives a task to someone, renames it, takes its date away, and says each in the commit', async () => {
    const s = setup({ [`${TASKS}/ficha.yaml`]: 'titulo: Ficha\nestado: por-hacer\nfecha: 2026-12-20\n' });
    await updateTask(s.deps, s.repo, ANA, 'ficha', { owner: { kind: 'agent', agentId: 'a-dev' }, title: 'Ficha de Play', due: null });
    expect(readPlanTask(s.state.files[`${TASKS}/ficha.yaml`]!)).toMatchObject({ title: 'Ficha de Play', owner: { kind: 'agent', slug: 'desarrollo' }, due: null });
    expect(s.state.commits[0]!.message).toBe('plan: Ana López da «Ficha» a Desarrollo, renombra «Ficha» a «Ficha de Play»');
    await updateTask(s.deps, s.repo, ANA, 'ficha', { owner: null });
    expect(s.state.commits[1]!.message).toBe('plan: Ana López deja «Ficha de Play» sin nadie');
  });

  it('touches a task an agent holds only for who may talk to that agent, and gives it none either', async () => {
    const s = setup({
      [`${TASKS}/m.yaml`]: 'titulo: M\nestado: por-hacer\nquien: { agente: marketing }\n',
      [`${TASKS}/b.yaml`]: BUILD,
      [`${TASKS}/x.yaml`]: 'titulo: X\nestado: por-hacer\n',
    });
    await expect(updateTask(s.deps, s.repo, ANA, 'm', { state: 'doing' })).rejects.toMatchObject({ code: 'not_allowed', status: 403 });
    await expect(updateTask(s.deps, s.repo, ANA, 'm', { owner: null })).rejects.toMatchObject({ code: 'not_allowed' });
    await expect(deleteTask(s.deps, s.repo, ANA, 'm')).rejects.toMatchObject({ code: 'not_allowed' });
    await expect(updateTask(s.deps, s.repo, ANA, 'x', { owner: { kind: 'agent', agentId: 'a-mkt' } })).rejects.toMatchObject({ code: 'not_allowed', status: 403 });
    expect(s.state.commits).toEqual([]);
    await updateTask(s.deps, s.repo, ANA, 'b', { notes: 'Mira la ficha.' });
    expect(readPlanTask(s.state.files[`${TASKS}/b.yaml`]!).notes).toBe('Mira la ficha.');
  });

  it('commits nothing for a change that changes nothing, and leaves the file as it was written', async () => {
    const s = setup({ [`${TASKS}/b.yaml`]: 'titulo: Build\nestado: en-marcha\nquien: {agente: desarrollo}\n', [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID });
    await updateTask(s.deps, s.repo, ANA, 'b', { state: 'doing', title: 'Build' });
    await updateMilestone(s.deps, s.repo, ANA, 'android-en-la-tienda', { month: '2026-12' });
    await updateOwnTask(s.deps, s.repo, DESARROLLO, 'b', { state: 'doing' });
    expect(s.state.commits).toEqual([]);
    expect(s.state.files[`${TASKS}/b.yaml`]).toBe('titulo: Build\nestado: en-marcha\nquien: {agente: desarrollo}\n');
  });

  it('writes a title on one line, and signs with a long name cut to the limit', async () => {
    const s = setup();
    const long: PersonAuthor = { ...ANA, name: `Ana ${'Lópezgarcía '.repeat(12)}`.trim() };
    const { id } = await createTask(s.deps, s.repo, long, { title: 'Ficha' });
    await updateTask(s.deps, s.repo, ANA, id, { title: 'Ficha\n  de   Play' });
    const task = readPlanTask(s.state.files[`${TASKS}/${id}.yaml`]!);
    expect(task.title).toBe('Ficha de Play');
    expect(task.origin!.by).toHaveLength(120);
    expect(s.state.commits.at(-1)!.message).toBe('plan: Ana López renombra «Ficha» a «Ficha de Play»');
  });

  it('refuses an id that isn’t one before it names a file', async () => {
    const s = setup({ [`${TASKS}/build.yaml`]: BUILD });
    for (const id of ['../../memoria/empresa/x', 'Build', '']) {
      await expect(updateOwnTask(s.deps, s.repo, DESARROLLO, id, { state: 'done' })).rejects.toMatchObject({ code: 'bad_id', status: 400 });
      await expect(setMilestoneNote(s.deps, s.repo, DIRECCION, id, 'x')).rejects.toMatchObject({ code: 'bad_id' });
      await expect(updateTask(s.deps, s.repo, ANA, id, { state: 'done' })).rejects.toMatchObject({ code: 'bad_id' });
      await expect(deleteTask(s.deps, s.repo, ANA, id)).rejects.toMatchObject({ code: 'bad_id' });
    }
    expect(s.state.commits).toEqual([]);
  });

  it('answers the write once committed even when projecting it fails, and projects again while the head moves', async () => {
    const s = setup();
    const broken = { ...s.deps, store: { ...s.store, applyPlan: async () => Promise.reject(new Error('db down')) } };
    const { id } = await createTask(broken, s.repo, ANA, { title: 'Ficha' });
    expect(s.state.files[`${TASKS}/${id}.yaml`]).toBeDefined();
    expect(s.tasks.has(id)).toBe(false);

    // Another write lands between this write's projection and its check of the head: projected again.
    let heads = 0;
    const moving = {
      ...s.repo,
      head: async () => {
        if (heads++ === 2) {
          s.state.files[`${TASKS}/otra.yaml`] = 'titulo: Otra\nestado: por-hacer\n';
          s.state.head++;
        }
        return s.repo.head();
      },
    } as RecordRepo;
    await updateTask(s.deps, moving, ANA, id, { state: 'doing' });
    expect(s.tasks.get(id)!.state).toBe('doing');
    expect(s.tasks.has('otra')).toBe(true);
  });

  it('says when the task is gone or its file can’t be read', async () => {
    const s = setup({ [`${TASKS}/rota.yaml`]: 'titulo: [\n' });
    await expect(updateTask(s.deps, s.repo, ANA, 'nada', { state: 'done' })).rejects.toMatchObject({ code: 'not_found', status: 404 });
    await expect(updateTask(s.deps, s.repo, ANA, 'rota', { state: 'done' })).rejects.toMatchObject({ code: 'unreadable' });
  });

  it('tries again on the new head when the record moved, and gives up after three', async () => {
    const s = setup({ [`${TASKS}/ficha.yaml`]: FICHA });
    s.state.moveOnce = true;
    await updateTask(s.deps, s.repo, ANA, 'ficha', { state: 'doing' });
    expect(s.state.commits).toHaveLength(1);
    const stuck = { ...s.repo, commit: async () => false } as RecordRepo;
    await expect(updateTask(s.deps, stuck, ANA, 'ficha', { state: 'done' })).rejects.toMatchObject({ code: 'record_moved', status: 409 });
  });

  it('deletes a task; one already gone commits nothing', async () => {
    const s = setup({ [`${TASKS}/ficha.yaml`]: FICHA });
    await projectPlan(s.store, s.repo, ORG, 'x');
    await deleteTask(s.deps, s.repo, ANA, 'ficha');
    expect(s.state.files[`${TASKS}/ficha.yaml`]).toBeUndefined();
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Ana López borra «Ficha de Google Play»']);
    expect(s.tasks.has('ficha')).toBe(false);
    await deleteTask(s.deps, s.repo, ANA, 'ficha');
    expect(s.state.commits).toHaveLength(1);
  });

  it('deletes a task whose file it can’t read, named by its id', async () => {
    const s = setup({ [`${TASKS}/rota.yaml`]: 'titulo: [\n' });
    await deleteTask(s.deps, s.repo, ANA, 'rota');
    expect(s.state.files[`${TASKS}/rota.yaml`]).toBeUndefined();
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Ana López borra «rota»']);
  });

  it('writes a milestone, changes it, closes it and opens it again', async () => {
    const s = setup();
    expect(await createMilestone(s.deps, s.repo, ANA, { title: 'Android en la tienda', month: '2026-12', due: '2026-12-24' })).toEqual({ id: 'android-en-la-tienda' });
    await updateMilestone(s.deps, s.repo, ANA, 'android-en-la-tienda', { explanation: 'En Google Play.' });
    await updateMilestone(s.deps, s.repo, ANA, 'android-en-la-tienda', { closed: true });
    expect(s.milestones.get('android-en-la-tienda')).toMatchObject({ closed: true, explanation: 'En Google Play.', due: '2026-12-24', origin: { kind: 'app', by: 'Ana López' } });
    await updateMilestone(s.deps, s.repo, ANA, 'android-en-la-tienda', { closed: false });
    expect(s.state.commits.map((c) => c.message)).toEqual([
      'plan: Ana López crea el hito «Android en la tienda»',
      'plan: Ana López cambia el hito «Android en la tienda»',
      'plan: Ana López cierra el hito «Android en la tienda»',
      'plan: Ana López abre otra vez el hito «Android en la tienda»',
    ]);
    await expect(updateMilestone(s.deps, s.repo, ANA, 'nada', { closed: true })).rejects.toMatchObject({ code: 'no_milestone' });
  });
});

describe('answerProposals', () => {
  const files = () => ({
    [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID,
    [`${MILESTONES}/feria.yaml`]: 'titulo: Feria\nmes: 2027-03\npropuesta: true\n',
    [`${TASKS}/gestoria.yaml`]: PROPOSED,
    [`${TASKS}/stand.yaml`]: 'titulo: Stand\nestado: por-hacer\npropuesta: true\nhito: feria\n',
    [`${TASKS}/carteles.yaml`]: 'titulo: Carteles\nestado: por-hacer\nhito: feria\n',
    [`${TASKS}/ruido.yaml`]: 'titulo: Igual deberíamos…\nestado: por-hacer\npropuesta: true\n',
    [`${TASKS}/build.yaml`]: BUILD,
  });

  it('accepts some with the person’s edits and discards others, in one commit', async () => {
    const s = setup(files());
    await projectPlan(s.store, s.repo, ORG, 'x');
    await answerProposals(s.deps, s.repo, ANA, { accept: [{ id: 'gestoria', owner: { kind: 'agent', agentId: 'a-dev' }, milestone: 'android-en-la-tienda', due: '2026-12-22' }], discard: ['ruido'] });
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Ana López acepta «Llamar a la gestoría» y descarta «Igual deberíamos…»']);
    expect(readPlanTask(s.state.files[`${TASKS}/gestoria.yaml`]!)).toMatchObject({
      proposal: false,
      doubt: null,
      proposedBy: 'Dirección',
      owner: { kind: 'agent', slug: 'desarrollo' },
      milestone: 'android-en-la-tienda',
      due: '2026-12-22',
    });
    expect(s.state.files[`${TASKS}/ruido.yaml`]).toBeUndefined();
    expect(s.tasks.get('gestoria')).toMatchObject({ proposal: false, agentId: 'a-dev' });
    expect(s.tasks.has('ruido')).toBe(false);
  });

  it('accepts a milestone, or discards it and takes it from the tasks that named it', async () => {
    const s = setup(files());
    await projectPlan(s.store, s.repo, ORG, 'x');
    await answerProposals(s.deps, s.repo, ANA, { discardMilestones: ['feria'], accept: [{ id: 'stand' }] });
    expect(s.state.files[`${MILESTONES}/feria.yaml`]).toBeUndefined();
    expect(readPlanTask(s.state.files[`${TASKS}/stand.yaml`]!)).toMatchObject({ proposal: false, milestone: null });
    expect(readPlanTask(s.state.files[`${TASKS}/carteles.yaml`]!).milestone).toBeNull();
    expect(s.state.commits).toHaveLength(1);
    const t = setup(files());
    await answerProposals(t.deps, t.repo, ANA, { acceptMilestones: ['feria'] });
    expect(readPlanMilestone(t.state.files[`${MILESTONES}/feria.yaml`]!).proposal).toBe(false);
  });

  it('is no error twice over, but refuses what is gone or no proposal', async () => {
    const s = setup(files());
    await answerProposals(s.deps, s.repo, ANA, { accept: [{ id: 'gestoria' }] });
    await answerProposals(s.deps, s.repo, ANA, { accept: [{ id: 'gestoria' }], discard: ['nunca-estuvo'] });
    expect(s.state.commits).toHaveLength(1);
    await expect(answerProposals(s.deps, s.repo, ANA, { accept: [{ id: 'nada' }] })).rejects.toMatchObject({ code: 'proposal_gone' });
    await expect(answerProposals(s.deps, s.repo, ANA, { discard: ['build'] })).rejects.toThrow('ya está en el plan');
    await expect(answerProposals(s.deps, s.repo, ANA, { discardMilestones: ['android-en-la-tienda'] })).rejects.toMatchObject({ code: 'not_a_proposal' });
    await expect(answerProposals(s.deps, s.repo, ANA, { accept: [{ id: 'stand', milestone: 'feria' }], discardMilestones: ['feria'] })).rejects.toMatchObject({ code: 'no_milestone' });
    expect(s.state.commits).toHaveLength(1);
  });

  it('accepting a task for an agent gives it to the agent: only who may talk to it', async () => {
    const s = setup({ [`${TASKS}/m.yaml`]: 'titulo: M\nestado: por-hacer\npropuesta: true\nquien: { agente: marketing }\n' });
    await expect(answerProposals(s.deps, s.repo, ANA, { accept: [{ id: 'm' }] })).rejects.toMatchObject({ code: 'not_allowed' });
    await answerProposals(s.deps, s.repo, ANA, { accept: [{ id: 'm', owner: { kind: 'person', userId: 'u-ana' } }] });
    expect(readPlanTask(s.state.files[`${TASKS}/m.yaml`]!).owner).toEqual({ kind: 'person', name: 'Ana López' });
  });
});

describe('importTrello', () => {
  const board = {
    name: 'Roadmap',
    lists: [
      { id: 'l1', name: 'Ideas' },
      { id: 'l2', name: 'Hecho' },
    ],
    members: [{ id: 'm1', fullName: 'Álvaro Pérez' }, { id: 'm2', fullName: 'Quien No Está' }],
    cards: [
      { id: 'c1', idList: 'l1', name: 'Ficha de Google Play', idMembers: ['m1'], due: '2026-12-20T10:00:00Z' },
      { id: 'c2', idList: 'l2', name: 'Login', idMembers: ['m2'], dateLastActivity: '2026-11-02T10:00:00Z' },
    ],
  };

  it('writes the open cards as proposals, each owned by the member its card names, and a second import brings none again', async () => {
    const s = setup({ [`${TASKS}/ficha-de-google-play.yaml`]: FICHA });
    expect(await importTrello(s.deps, s.repo, ANA, board)).toEqual({ proposed: 2, already: 0 });
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Ana López trae 2 tarjetas de Trello («Roadmap»)']);
    expect(readPlanTask(s.state.files[`${TASKS}/ficha-de-google-play-2.yaml`]!)).toMatchObject({
      proposal: true,
      proposedBy: 'Ana López',
      state: 'todo',
      due: '2026-12-20',
      owner: { kind: 'person', name: 'Álvaro Pérez' },
      origin: { kind: 'trello', card: 'c1', by: 'Ana López' },
    });
    expect(readPlanTask(s.state.files[`${TASKS}/login.yaml`]!)).toMatchObject({ state: 'done', done: '2026-11-02', owner: null });
    expect(await importTrello(s.deps, s.repo, ANA, board)).toEqual({ proposed: 0, already: 2 });
    expect(s.state.commits).toHaveLength(1);
  });

  it('refuses what isn’t a board’s export, and a board past the limit', async () => {
    const s = setup();
    await expect(importTrello(s.deps, s.repo, ANA, { foo: 1 })).rejects.toMatchObject({ code: 'not_trello', status: 400 });
    const big = { lists: [{ id: 'l', name: 'Ideas' }], cards: Array.from({ length: 301 }, (_, i) => ({ id: `c${i}`, idList: 'l', name: `Tarjeta ${i}` })) };
    await expect(importTrello(s.deps, s.repo, ANA, big)).rejects.toMatchObject({ code: 'too_many' });
    expect(s.state.commits).toEqual([]);
  });
});

describe('an agent’s changes', () => {
  const origin = { kind: 'audio' as const, messageId: '0b7c3a52-1b2a-4c1e-9d55-3f0f8e2a6b11', by: 'Álvaro', date: '2026-12-17', card: null };

  it('proposes milestones and tasks, a task under a milestone named by its title, signed with the agent’s name', async () => {
    const s = setup({ [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID });
    const out = await proposePlan(s.deps, s.repo, DIRECCION, {
      milestones: [{ title: 'Feria de Bilbao', month: '2027-03', origin }],
      tasks: [
        { title: 'Reservar stand', milestone: 'feria de bilbao', owner: { kind: 'person', name: 'Álvaro' }, origin },
        { title: 'Capturas', milestone: 'android-en-la-tienda', owner: { kind: 'agent', slug: 'marketing' }, doubt: 'Lo dijo con un «igual».', origin },
      ],
    });
    expect(out).toEqual({ milestones: ['feria-de-bilbao'], tasks: ['reservar-stand', 'capturas'], milestoneOf: ['feria-de-bilbao'], duplicates: [] });
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Dirección propone «Feria de Bilbao», «Reservar stand» y «Capturas»']);
    expect(readPlanMilestone(s.state.files[`${MILESTONES}/feria-de-bilbao.yaml`]!)).toMatchObject({ proposal: true, proposedBy: 'Dirección', origin });
    expect(readPlanTask(s.state.files[`${TASKS}/reservar-stand.yaml`]!)).toMatchObject({ proposal: true, milestone: 'feria-de-bilbao', created: '2026-12-19', origin });
    expect(s.tasks.get('capturas')).toMatchObject({ proposal: true, doubt: 'Lo dijo con un «igual».', agentId: 'a-mkt' });
  });

  it('refuses an agent or a milestone it can’t find, and what is over the limits', async () => {
    const s = setup();
    await expect(proposePlan(s.deps, s.repo, DIRECCION, { tasks: [{ title: 'X', owner: { kind: 'agent', slug: 'legal' }, origin }] })).rejects.toMatchObject({ code: 'no_agent' });
    await expect(proposePlan(s.deps, s.repo, DIRECCION, { tasks: [{ title: 'X', milestone: 'nada', origin }] })).rejects.toMatchObject({ code: 'no_milestone' });
    await expect(proposePlan(s.deps, s.repo, DIRECCION, { tasks: [{ title: 'X', doubt: 'y'.repeat(301), origin }] })).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(/duda pasa de 300/) });
    await expect(proposePlan(s.deps, s.repo, DIRECCION, {})).rejects.toMatchObject({ code: 'empty' });
    const many = Array.from({ length: 51 }, (_, i) => ({ title: `T${i}`, origin }));
    await expect(proposePlan(s.deps, s.repo, DIRECCION, { tasks: many })).rejects.toMatchObject({ code: 'too_many' });
    expect(s.state.commits).toEqual([]);
  });

  // plan-tab-v2.md, B.5: the engine checks too, not only the prompt.
  const LEGAL = 'titulo: Contratar asesoría legal\nestado: por-hacer\npropuesta: true\npropone: Dirección\n';
  const BASE_LEGAL = 'titulo: Base legal\nmes: 2027-01\npropuesta: true\npropone: Dirección\n';
  async function projected(files: Record<string, string>) {
    const s = setup(files);
    await projectPlan(s.store, s.repo, ORG, (await s.repo.head()).sha);
    return s;
  }

  it('drops a task near-identical to an open one or to a proposal waiting in «Revisar», and says which', async () => {
    const s = await projected({ [`${TASKS}/contratar-asesoria-legal.yaml`]: LEGAL, [`${TASKS}/ficha.yaml`]: FICHA, [`${TASKS}/build.yaml`]: BUILD });
    const out = await proposePlan(s.deps, s.repo, DIRECCION, {
      tasks: [
        { title: 'Contratar una asesoría legal', origin },
        { title: 'Subir ficha de Google Play', origin },
        { title: 'Ficha de Google Play', origin },
        // Jaime's example: one piece of work in other words passes the engine; merging it is the prompt's.
        { title: 'Conseguir documento firmado por abogado', origin },
      ],
    });
    expect(out.tasks).toEqual(['subir-ficha-de-google-play', 'conseguir-documento-firmado-por-abogado']);
    expect(out.duplicates).toEqual([
      { kind: 'task', title: 'Contratar una asesoría legal', of: { id: 'contratar-asesoria-legal', title: 'Contratar asesoría legal', proposal: true } },
      { kind: 'task', title: 'Ficha de Google Play', of: { id: 'ficha', title: 'Ficha de Google Play', proposal: false } },
    ]);
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Dirección propone «Subir ficha de Google Play» y «Conseguir documento firmado por abogado»']);
    expect(s.state.files[`${TASKS}/contratar-una-asesoria-legal.yaml`]).toBeUndefined();
  });

  it('drops the second of two near-identical in one call, and lets a done task be proposed again', async () => {
    const s = await projected({ [`${TASKS}/build.yaml`]: 'titulo: Pagar el IVA\nestado: hecha\nhecha: 2026-10-20\n' });
    const out = await proposePlan(s.deps, s.repo, DIRECCION, { tasks: [{ title: 'Pagar el IVA', origin }, { title: 'Llamar a la gestoría', origin }, { title: 'Llamar a la gestoria', origin }] });
    expect(out.tasks).toEqual(['pagar-el-iva', 'llamar-a-la-gestoria']);
    expect(out.duplicates).toEqual([{ kind: 'task', title: 'Llamar a la gestoria', of: { id: null, title: 'Llamar a la gestoría', proposal: true } }]);
  });

  it('drops a milestone the plan has, and gives the tasks that name it by title the plan’s', async () => {
    const s = await projected({ [`${MILESTONES}/base-legal.yaml`]: BASE_LEGAL, [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID });
    const out = await proposePlan(s.deps, s.repo, DIRECCION, {
      milestones: [{ title: 'La base legal', month: '2027-01', origin }],
      tasks: [{ title: 'Asesoría legal: contratarla y firmar los términos', milestone: 'La base legal', origin }],
    });
    expect(out).toMatchObject({ milestones: [], tasks: ['asesoria-legal-contratarla-y-firmar-los-terminos'], milestoneOf: ['base-legal'] });
    expect(out.duplicates).toEqual([{ kind: 'milestone', title: 'La base legal', of: { id: 'base-legal', title: 'Base legal', proposal: true } }]);
    expect(readPlanTask(s.state.files[`${TASKS}/asesoria-legal-contratarla-y-firmar-los-terminos.yaml`]!).milestone).toBe('base-legal');
  });

  it('commits nothing when everything was in the plan already', async () => {
    const s = await projected({ [`${TASKS}/contratar-asesoria-legal.yaml`]: LEGAL });
    const out = await proposePlan(s.deps, s.repo, DIRECCION, { tasks: [{ title: 'Contratar asesoría legal', origin }] });
    expect(out).toMatchObject({ milestones: [], tasks: [], duplicates: [expect.objectContaining({ title: 'Contratar asesoría legal' })] });
    expect(s.state.commits).toEqual([]);
  });

  it('puts an agent’s tasks it is woken for in progress, signed by Ghostaff, and only those still to do', async () => {
    const todo = (title: string, extra = '') => `titulo: ${title}\nestado: por-hacer\nquien: { agente: desarrollo }\n${extra}`;
    const s = await projected({
      [`${TASKS}/iconos.yaml`]: todo('Iconos'),
      [`${TASKS}/capturas.yaml`]: todo('Capturas'),
      [`${TASKS}/build.yaml`]: BUILD,
      [`${TASKS}/hecha.yaml`]: 'titulo: Hecha\nestado: hecha\nquien: { agente: desarrollo }\n',
      [`${TASKS}/ajena.yaml`]: 'titulo: Ajena\nestado: por-hacer\nquien: { agente: marketing }\n',
      [`${TASKS}/p.yaml`]: todo('P', 'propuesta: true\n'),
    });
    expect(await startTasks(s.deps, s.repo, DESARROLLO, ['iconos', 'capturas', 'build', 'hecha', 'ajena', 'p', 'no-existe'])).toEqual(['iconos', 'capturas']);
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Ghostaff pone en marcha «Iconos» y «Capturas» al avisar a Desarrollo']);
    expect(readPlanTask(s.state.files[`${TASKS}/iconos.yaml`]!)).toMatchObject({ state: 'doing', done: null });
    expect(s.tasks.get('capturas')).toMatchObject({ state: 'doing' });
    expect(readPlanTask(s.state.files[`${TASKS}/hecha.yaml`]!).state).toBe('done');
    expect(readPlanTask(s.state.files[`${TASKS}/ajena.yaml`]!).state).toBe('todo');
    expect(readPlanTask(s.state.files[`${TASKS}/p.yaml`]!).state).toBe('todo');
    // Nothing left to start commits nothing.
    expect(await startTasks(s.deps, s.repo, DESARROLLO, ['iconos', 'build'])).toEqual([]);
    expect(s.state.commits).toHaveLength(1);
  });

  it('writes the main agent’s line on a milestone, and takes it away', async () => {
    const s = setup({ [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID });
    await setMilestoneNote(s.deps, s.repo, DIRECCION, 'android-en-la-tienda', 'Va bien si la ficha está el viernes.');
    expect(s.milestones.get('android-en-la-tienda')!.note).toBe('Va bien si la ficha está el viernes.');
    await setMilestoneNote(s.deps, s.repo, DIRECCION, 'android-en-la-tienda', 'Va bien si la ficha está el viernes.');
    await setMilestoneNote(s.deps, s.repo, DIRECCION, 'android-en-la-tienda', null);
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Dirección escribe sobre el hito «Android en la tienda»', 'plan: Dirección quita su nota del hito «Android en la tienda»']);
    expect(readPlanMilestone(s.state.files[`${MILESTONES}/android-en-la-tienda.yaml`]!).note).toBeNull();
  });

  it('lets an agent move and note a task of its own, never another’s nor a proposal', async () => {
    const s = setup({ [`${TASKS}/build.yaml`]: BUILD, [`${TASKS}/ficha.yaml`]: FICHA, [`${TASKS}/p.yaml`]: 'titulo: P\nestado: por-hacer\npropuesta: true\nquien: { agente: desarrollo }\n' });
    await updateOwnTask(s.deps, s.repo, DESARROLLO, 'build', { state: 'done', notes: 'Subido a la pista interna.' });
    expect(readPlanTask(s.state.files[`${TASKS}/build.yaml`]!)).toMatchObject({ state: 'done', done: '2026-12-19', notes: 'Subido a la pista interna.' });
    await updateOwnTask(s.deps, s.repo, DESARROLLO, 'build', { notes: 'Y a producción.' });
    expect(s.state.commits.map((c) => c.message)).toEqual(['plan: Desarrollo mueve «Build» a hecha', 'plan: Desarrollo apunta en «Build»']);
    await expect(updateOwnTask(s.deps, s.repo, DESARROLLO, 'ficha', { state: 'done' })).rejects.toMatchObject({ code: 'not_yours', status: 403 });
    await expect(updateOwnTask(s.deps, s.repo, DIRECCION, 'build', { state: 'todo' })).rejects.toMatchObject({ code: 'not_yours' });
    await expect(updateOwnTask(s.deps, s.repo, DESARROLLO, 'p', { state: 'doing' })).rejects.toMatchObject({ code: 'proposal' });
    expect(s.state.commits).toHaveLength(2);
  });
});

// The plan sees the work, slice 1: a task that mirrors a plan of the code is moved by the code, not by hand.
describe('a mirrored task', () => {
  const FUENTE = 'fuente: { repo: ghostaff-ai/app, plan: plan-tab-v2, etapa: ongoing }\n';
  const MIRRORED = `titulo: Plan tab v2\nestado: por-hacer\nquien: { agente: desarrollo }\n${FUENTE}`;
  const mirrored = () => setup({ [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID, [`${TASKS}/plan-tab-v2.yaml`]: MIRRORED });
  const file = (s: ReturnType<typeof mirrored>) => readPlanTask(s.state.files[`${TASKS}/plan-tab-v2.yaml`]!);

  it('refuses a person’s change of its state, whole, and takes its milestone, owner, date and notes', async () => {
    const s = mirrored();
    const refused = { status: 409, code: 'moves_with_code', message: '«Plan tab v2» se mueve con el código: su estado cambia con lo que llega a develop y a beta.' };
    await expect(updateTask(s.deps, s.repo, ANA, 'plan-tab-v2', { state: 'done' })).rejects.toMatchObject(refused);
    await expect(updateTask(s.deps, s.repo, ANA, 'plan-tab-v2', { state: 'todo', notes: 'No.' })).rejects.toMatchObject(refused);
    expect(s.state.commits).toEqual([]);
    await updateTask(s.deps, s.repo, ANA, 'plan-tab-v2', { milestone: 'android-en-la-tienda', owner: null, due: '2026-12-24', notes: 'Con Álvaro.' });
    expect(file(s)).toMatchObject({ state: 'todo', milestone: 'android-en-la-tienda', owner: null, due: '2026-12-24', notes: 'Con Álvaro.', source: { repo: 'ghostaff-ai/app', plan: 'plan-tab-v2' } });
  });

  it('refuses a person’s change of its title, whole: it is its plan’s', async () => {
    const s = mirrored();
    const refused = { status: 409, code: 'moves_with_code', message: '«Plan tab v2» se mueve con el código: su título es el de su plan.' };
    await expect(updateTask(s.deps, s.repo, ANA, 'plan-tab-v2', { title: 'Otro', notes: 'No.' })).rejects.toMatchObject(refused);
    expect(s.state.commits).toEqual([]);
  });

  it('is not deleted: it would come back', async () => {
    const s = mirrored();
    await expect(deleteTask(s.deps, s.repo, ANA, 'plan-tab-v2')).rejects.toMatchObject({ status: 409, code: 'moves_with_code', message: expect.stringMatching(/^«Plan tab v2» se mueve con el código/) });
    expect(s.state.commits).toEqual([]);
  });

  it('refuses its agent’s change of its state, in the agent’s words, and takes its notes', async () => {
    const s = mirrored();
    await expect(updateOwnTask(s.deps, s.repo, DESARROLLO, 'plan-tab-v2', { state: 'done', addNote: 'Hecho.' })).rejects.toMatchObject({
      status: 409,
      code: 'moves_with_code',
      message: 'Esta tarea se mueve con el código: se cerrará sola cuando su código llegue a beta. Apunta en notas lo que hiciste.',
    });
    expect(s.state.commits).toEqual([]);
    await updateOwnTask(s.deps, s.repo, DESARROLLO, 'plan-tab-v2', { addNote: 'Abierta la PR.' });
    expect(file(s)).toMatchObject({ state: 'todo', notes: '2026-12-19: Abierta la PR.' });
  });

  it('is still put in progress when the engine wakes its agent: the run is evidence', async () => {
    const s = mirrored();
    expect(await startTasks(s.deps, s.repo, DESARROLLO, ['plan-tab-v2'])).toEqual(['plan-tab-v2']);
    expect(file(s).state).toBe('doing');
  });
});

describe('the routes’ input', () => {
  const refuses = (parse: () => unknown, why: RegExp) => {
    try {
      parse();
    } catch (e) {
      expect(e).toBeInstanceOf(PlanRefusal);
      expect((e as PlanRefusal).status).toBe(400);
      expect((e as PlanRefusal).message).toMatch(why);
      return;
    }
    throw new Error('not refused');
  };

  it('takes a task strictly: trimmed, every field checked, nothing it doesn’t know', () => {
    expect(parseNewTask({ title: '  Ficha ', owner: { kind: 'person', userId: '00000000-0000-0000-0000-00000000000a' }, due: '2026-12-20', notes: '' })).toEqual({
      title: 'Ficha',
      state: undefined,
      owner: { kind: 'person', userId: '00000000-0000-0000-0000-00000000000a' },
      milestone: undefined,
      due: '2026-12-20',
      notes: null,
    });
    refuses(() => parseNewTask({ title: ' ' }), /title/);
    refuses(() => parseNewTask({ title: 'x'.repeat(201) }), /title/);
    refuses(() => parseNewTask({ title: 'X', priority: 1 }), /unknown fields: priority/);
    refuses(() => parseNewTask({ title: 'X', state: 'hecha' }), /state/);
    refuses(() => parseNewTask({ title: 'X', due: '2026-02-30' }), /due/);
    refuses(() => parseNewTask({ title: 'X', milestone: '../AGENTS' }), /milestone/);
    refuses(() => parseNewTask({ title: 'X', owner: { kind: 'agent', agentId: 'desarrollo' } }), /owner/);
    refuses(() => parseNewTask({ title: 'X', owner: { kind: 'agent', agentId: '00000000-0000-0000-0000-00000000000a', userId: '00000000-0000-0000-0000-00000000000a' } }), /owner/);
    refuses(() => parseNewTask([]), /JSON object/);
  });

  it('takes a change with only what it changes, null to take something away', () => {
    expect(parseTaskPatch({ state: 'done', owner: null, due: null })).toEqual({ state: 'done', owner: null, due: null });
    refuses(() => parseTaskPatch({}), /nothing to change/);
    expect(parseTaskPatch({ state: 'done', done: '2026-12-09' })).toEqual({ state: 'done', done: '2026-12-09' });
    refuses(() => parseTaskPatch({ done: '2026-12-09' }), /done/);
    refuses(() => parseTaskPatch({ state: 'todo', done: '2026-12-09' }), /done/);
    refuses(() => parseTaskPatch({ state: 'done', done: '9 dic' }), /done/);
    refuses(() => parseMilestonePatch({ closed: 'yes' }), /closed/);
    expect(parseMilestonePatch({ closed: true, month: '2027-01' })).toEqual({ closed: true, month: '2027-01' });
  });

  it('takes «Guardar N» with each id once, and at most a batch', () => {
    expect(parseProposalAnswer({ accept: [{ id: 'a', owner: null }], discard: ['b'] })).toEqual({ accept: [{ id: 'a', owner: null }], discard: ['b'], acceptMilestones: [], discardMilestones: [] });
    refuses(() => parseProposalAnswer({}), /nothing/);
    refuses(() => parseProposalAnswer({ accept: [{ id: 'a' }], discard: ['a'] }), /twice/);
    refuses(() => parseProposalAnswer({ discard: Array.from({ length: 51 }, (_, i) => `t-${i}`) }), /at most 50/);
    refuses(() => parseProposalAnswer({ accept: [{ id: 'a', state: 'done' }] }), /unknown fields: state/);
  });
});

describe('the plan’s routes', () => {
  function app(opts: { record?: boolean; plan?: boolean } = {}) {
    const s = setup({ [`${TASKS}/ficha.yaml`]: FICHA, [`${MILESTONES}/android-en-la-tienda.yaml`]: ANDROID });
    const levels: Record<string, Level> = { 'u-ana': 'talk' };
    const chat = { levelFor: async (a: string, u: string) => (a === SOPORTE ? (levels[u] ?? 'none') : 'none') } as unknown as ChatStore;
    const members: Record<string, string> = { 'u-ana': 'Ana López', 'u-beto': 'Beto' };
    const a = createApp({
      store: { membership: async (org: string, user: string) => (org === ORG && members[user] ? { role: 'member', displayName: members[user] } : null) } as never,
      vault: new MemoryVault(),
      checks: {} as never,
      userFromToken: async (t) => t,
      chat: { chat, flushMs: 0, writerFor: async () => null as never, toolsFor: async () => NO_TOOLS },
      ...(opts.plan === false ? {} : { plan: { ...s.deps, repoFor: async () => (opts.record === false ? null : s.repo) } }),
      accounts: {} as never,
      actions: {} as never,
    });
    const call = (method: string, path: string, user: string, body?: unknown) =>
      a.request(`/orgs/${ORG}/plan/${path}`, {
        method,
        headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
    return { s, call };
  }

  it('lets a member write, move and delete tasks and milestones, each answered once the database has it', async () => {
    const { s, call } = app();
    const made = await call('POST', 'tasks', 'u-ana', { title: 'Capturas', milestone: 'android-en-la-tienda', owner: { kind: 'agent', agentId: SOPORTE } });
    expect(made.status).toBe(201);
    expect(await made.json()).toEqual({ id: 'capturas' });
    expect(s.tasks.get('capturas')).toMatchObject({ agentId: SOPORTE, milestone: 'android-en-la-tienda' });
    expect((await call('PATCH', 'tasks/capturas', 'u-ana', { state: 'doing' })).status).toBe(200);
    expect(s.tasks.get('capturas')!.state).toBe('doing');
    expect((await call('DELETE', 'tasks/ficha', 'u-ana')).status).toBe(200);
    expect(s.tasks.has('ficha')).toBe(false);
    expect((await call('POST', 'milestones', 'u-ana', { title: 'Feria', month: '2027-03' })).status).toBe(201);
    expect((await call('PATCH', 'milestones/feria', 'u-ana', { closed: true })).status).toBe(200);
    expect(s.milestones.get('feria')!.closed).toBe(true);
    expect(s.state.commits.map((c) => c.message)).toEqual([
      'plan: Ana López añade «Capturas» para Soporte',
      'plan: Ana López mueve «Capturas» a en marcha',
      'plan: Ana López borra «Ficha de Google Play»',
      'plan: Ana López crea el hito «Feria»',
      'plan: Ana López cierra el hito «Feria»',
    ]);
  });

  it('accepts proposals and imports a Trello export', async () => {
    const { s, call } = app();
    const trello = { name: 'R', lists: [{ id: 'l', name: 'Ideas' }], cards: [{ id: 'c1', idList: 'l', name: 'Login' }] };
    const imported = await call('POST', 'trello', 'u-ana', trello);
    expect(await imported.json()).toEqual({ proposed: 1, already: 0 });
    expect(s.tasks.get('login')).toMatchObject({ proposal: true });
    expect((await call('POST', 'proposals', 'u-ana', { accept: [{ id: 'login', milestone: 'android-en-la-tienda' }] })).status).toBe(200);
    expect(s.tasks.get('login')).toMatchObject({ proposal: false, milestone: 'android-en-la-tienda' });
  });

  it('is for members only, and writes nothing for anyone else', async () => {
    const { s, call } = app();
    const res = await call('POST', 'tasks', 'u-otra', { title: 'X' });
    expect(res.status).toBe(403);
    expect((await call('PATCH', 'tasks/ficha', 'u-otra', { state: 'done' })).status).toBe(403);
    expect((await call('DELETE', 'tasks/ficha', 'u-otra')).status).toBe(403);
    expect((await call('POST', 'trello', 'u-otra', { lists: [], cards: [] })).status).toBe(403);
    expect((await call('POST', 'trello', 'u-otra', 'no json')).status).toBe(403);
    expect((await call('POST', 'proposals', 'u-otra', { discard: ['ficha'] })).status).toBe(403);
    expect((await call('POST', 'milestones', 'u-otra', { title: 'F', month: '2027-03' })).status).toBe(403);
    expect((await call('PATCH', 'milestones/android-en-la-tienda', 'u-otra', { closed: true })).status).toBe(403);
    expect(s.state.commits).toEqual([]);
  });

  it('refuses a bad body or id before anything else, and says in words why a change can’t be made', async () => {
    const { s, call } = app();
    expect((await call('POST', 'tasks', 'u-ana', { title: 'X', state: 'hecha' })).status).toBe(400);
    expect((await call('POST', 'tasks', 'u-ana', 'no json')).status).toBe(400);
    expect((await call('PATCH', 'tasks/Ficha', 'u-ana', { state: 'done' })).status).toBe(400);
    expect((await call('POST', 'trello', 'u-ana', 'no json')).status).toBe(400);
    const gone = await call('PATCH', 'tasks/nada', 'u-ana', { state: 'done' });
    expect(gone.status).toBe(404);
    expect(await gone.json()).toEqual({ error: 'not_found', message: 'La tarea «nada» ya no está en el plan.' });
    const noAgent = await call('POST', 'tasks', 'u-ana', { title: 'X', owner: { kind: 'agent', agentId: '00000000-0000-0000-0000-0000000000ff' } });
    expect(noAgent.status).toBe(404);
    // Beto is a member who may not talk to Soporte: he gives it nothing.
    const notAllowed = await call('PATCH', 'tasks/ficha', 'u-beto', { owner: { kind: 'agent', agentId: SOPORTE } });
    expect(notAllowed.status).toBe(403);
    expect(await notAllowed.json()).toMatchObject({ error: 'not_allowed' });
    expect(s.state.commits).toEqual([]);
  });

  it('says so when the organisation has no record this engine reaches, or the plan is off', async () => {
    expect((await app({ record: false }).call('POST', 'tasks', 'u-ana', { title: 'X' })).status).toBe(409);
    expect((await app({ plan: false }).call('POST', 'tasks', 'u-ana', { title: 'X' })).status).toBe(503);
  });

  it('answers a browser’s preflight for a change', async () => {
    const { call } = app();
    const res = await call('OPTIONS', 'tasks/ficha', 'u-ana');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('PATCH');
  });
});
