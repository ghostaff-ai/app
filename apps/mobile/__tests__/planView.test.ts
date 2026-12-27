import type { Agent, OrgMember, Plan, PlanTask } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import {
  dayLabel,
  initialTicks,
  milestoneFocus,
  monthLabel,
  ownerChoices,
  ownerLook,
  originLine,
  planErrorText,
  planStrip,
  planUnreachable,
  proposalAnswer,
  proposalGroups,
  proposalKey,
  proposalsTitle,
  proposalsUnder,
  saveLabel,
  stripFilter,
  taskSignal,
} from '@/lib/plan';
import { milestone, task } from '@/test/planFixtures';

// The Plan tab's view model (lib/plan.ts): what the board, a task and «Revisar» show, from the plan as read.

const TODAY = '2026-12-18';

const agent = (id: string, name: string, over: Partial<Agent> = {}) => ({ id, name, ghost: 'redes', isMain: false, ...over }) as Agent;
const member = (userId: string, displayName: string): OrgMember => ({ userId, displayName, role: 'member' });
const now = (working: string[] = [], waiting: Record<string, number> = {}) => ({ working: new Set(working), waiting });

describe('words for days and months', () => {
  it('says a task’s day the short way, by weekday in the coming week', () => {
    expect(dayLabel('2026-12-18', TODAY)).toBe('hoy');
    expect(dayLabel('2026-12-19', TODAY)).toBe('mañana');
    expect(dayLabel('2026-12-17', TODAY)).toBe('ayer');
    expect(dayLabel('2026-12-21', TODAY)).toBe('lun 21');
    expect(dayLabel('2026-12-25', TODAY)).toBe('25 dic');
    expect(dayLabel('2027-01-09', TODAY)).toBe('9 ene');
  });

  it('names a month, with its year only when it isn’t this one', () => {
    expect(monthLabel('2026-12', TODAY)).toBe('Diciembre');
    expect(monthLabel('2027-01', TODAY)).toBe('Enero 2027');
  });
});

describe('the strip and its filter', () => {
  const plan: Plan = {
    milestones: [milestone('android', { title: 'Android en la tienda', due: '2026-12-24', note: 'Va bien.' }), milestone('clientes', { month: '2027-02' }), milestone('viejo', { closed: true }), milestone('quizas', { proposal: true })],
    tasks: [task('a', { milestone: 'android', state: 'done' }), task('b', { milestone: 'android' }), task('c', { milestone: 'android', proposal: true })],
  };

  it('starts with «Todo», then the open milestones that are not proposals, each with its progress', () => {
    expect(planStrip(plan, TODAY)).toEqual([
      { id: null, month: 'Todo', title: 'Próximos meses', progress: null },
      { id: 'android', month: 'Diciembre', title: 'Android en la tienda', progress: { done: 1, total: 2 } },
      { id: 'clientes', month: 'Febrero 2027', title: 'clientes', progress: { done: 0, total: 0 } },
    ]);
  });

  it('falls back to «Todo» when the milestone picked left the strip', () => {
    expect(stripFilter(plan, 'android')).toBe('android');
    expect(stripFilter(plan, 'viejo')).toBeNull();
    expect(stripFilter(plan, 'gone')).toBeNull();
  });

  it('gives a picked milestone its line: when, how far, and Dirección’s note', () => {
    expect(milestoneFocus(plan, 'android', TODAY)).toMatchObject({ when: 'Antes del 24 dic', count: '1 de 2 hechas', part: 0.5, note: 'Va bien.' });
    expect(milestoneFocus(plan, 'clientes', TODAY)).toMatchObject({ when: 'Febrero 2027', count: '0 de 0 hechas', part: 0, note: null });
    expect(milestoneFocus(plan, null, TODAY)).toBeNull();
  });
});

describe('what a task’s row says on its right', () => {
  const mine = { kind: 'agent' as const, agentId: 'mk', slug: 'marketing' };

  it('says «Te espera» while its agent has a decision open for you, before «Trabajando»', () => {
    expect(taskSignal(task('t', { owner: mine, state: 'doing' }), now(['mk'], { mk: 1 }), TODAY)).toEqual({ kind: 'waiting' });
    expect(taskSignal(task('t', { owner: mine, state: 'doing' }), now(['mk']), TODAY)).toEqual({ kind: 'working' });
  });

  it('lights up only a task its agent has taken up, so an agent at work doesn’t light all its tasks', () => {
    expect(taskSignal(task('t', { owner: mine, due: '2026-12-21' }), now(['mk']), TODAY)).toEqual({ kind: 'day', text: 'lun 21' });
    expect(taskSignal(task('t', { owner: mine, agentToldAt: '2026-12-18T09:00:00Z' }), now(['mk']), TODAY)).toEqual({ kind: 'working' });
    expect(taskSignal(task('t', { owner: mine, state: 'done', done: '2026-12-09' }), now(['mk'], { mk: 2 }), TODAY)).toEqual({ kind: 'day', text: '9 dic' });
  });

  it('says the phase before the day, after «Te espera», «Trabajando» and a passed day', () => {
    const at = (over: Partial<PlanTask>) => task('t', { owner: mine, state: 'doing', phase: 'develop', due: '2026-12-21', ...over });
    expect(taskSignal(at({}), now(['mk'], { mk: 1 }), TODAY)).toEqual({ kind: 'waiting' });
    expect(taskSignal(at({}), now(['mk']), TODAY)).toEqual({ kind: 'working' });
    expect(taskSignal(at({ due: '2026-12-09' }), now(), TODAY)).toEqual({ kind: 'late', text: '9 dic' });
    expect(taskSignal(at({}), now(), TODAY)).toEqual({ kind: 'phase', text: 'En develop' });
    expect(taskSignal(at({ due: null }), now(), TODAY)).toEqual({ kind: 'phase', text: 'En develop' });
  });

  it('says a done task’s done day, not its phase', () => {
    expect(taskSignal(task('t', { state: 'done', done: '2026-12-09', phase: 'beta' }), now(), TODAY)).toEqual({ kind: 'day', text: '9 dic' });
    expect(taskSignal(task('t', { state: 'done', phase: 'beta' }), now(), TODAY)).toBeNull();
  });

  it('says a person’s task’s day, or nothing without one', () => {
    const person = { kind: 'person' as const, userId: 'u1', name: 'Ana' };
    expect(taskSignal(task('t', { owner: person, state: 'doing', due: '2026-12-31' }), now(['u1']), TODAY)).toEqual({ kind: 'day', text: '31 dic' });
    expect(taskSignal(task('t', { owner: person }), now(), TODAY)).toBeNull();
  });
});

describe('who does a task', () => {
  const agents = [agent('mk', 'Marketing'), agent('dir', 'Dirección', { isMain: true, ghost: 'secretaria' }), agent('fin', 'Finanzas', { ghost: 'finanzas' })];
  const members = [member('u2', 'Álvaro'), member('me', 'Jaime'), member('u3', 'Ana')];

  it('offers you first, the others by name, then only the agents you may talk to, the main one first', () => {
    const choices = ownerChoices('me', members, agents, { mk: 'talk', dir: 'talk', fin: 'read' });
    expect(choices.map((c) => c.label)).toEqual(['Yo', 'Álvaro', 'Ana', 'Dirección', 'Marketing']);
    expect(choices[3]!.input).toEqual({ kind: 'agent', agentId: 'dir' });
    expect(choices[0]!.input).toEqual({ kind: 'person', userId: 'me' });
  });

  it('draws an agent by its row, or by its folder when no agent has it any more', () => {
    expect(ownerLook({ kind: 'agent', agentId: 'fin', slug: 'finanzas' }, agents, members)).toEqual({ kind: 'agent', name: 'Finanzas', ghost: 'finanzas', appearance: null, agentId: 'fin' });
    expect(ownerLook({ kind: 'agent', agentId: null, slug: 'ventas-sur' }, agents, members)).toEqual({ kind: 'agent', name: 'Ventas sur', ghost: 'base', appearance: null, agentId: null });
    expect(ownerLook({ kind: 'person', userId: 'u2', name: 'Álvaro P.' }, agents, members)).toEqual({ kind: 'person', name: 'Álvaro', userId: 'u2' });
    expect(ownerLook({ kind: 'person', userId: null, name: 'Gestoría' }, agents, members)).toEqual({ kind: 'person', name: 'Gestoría', userId: null });
  });
});

describe('Dirección’s proposals', () => {
  const audio = { kind: 'audio' as const, messageId: 'm1', by: 'Álvaro', date: '2026-12-17', card: null };
  const plan: Plan = {
    milestones: [milestone('android'), milestone('huawei', { proposal: true, proposedBy: 'Dirección', origin: audio, doubt: 'Lo dijo con un «igual».' })],
    tasks: [
      task('reels', { proposal: true, proposedBy: 'Dirección', origin: audio, milestone: 'android' }),
      task('mirar-huawei', { proposal: true, proposedBy: 'Dirección', origin: audio, milestone: 'huawei' }),
      task('gestoria', { proposal: true, proposedBy: 'Dirección', origin: { kind: 'message', messageId: 'm2', by: 'Jaime', date: '2026-12-18', card: null }, doubt: 'No sé si lo dijo en serio.' }),
      task('build', { milestone: 'android' }),
    ],
  };

  it('come together on the card, a milestone’s own when the board is filtered by it', () => {
    expect(proposalsUnder(plan, null).tasks.map((t) => t.id)).toEqual(['reels', 'mirar-huawei', 'gestoria']);
    expect(proposalsUnder(plan, null).milestones.map((m) => m.id)).toEqual(['huawei']);
    expect(proposalsUnder(plan, 'android')).toEqual({ tasks: [plan.tasks[0]], milestones: [] });
    expect(proposalsTitle(proposalsUnder(plan, null))).toBe('Dirección propone 1 hito y 3 tareas');
    expect(proposalsTitle({ tasks: [task('x', { proposedBy: 'Jaime' }), task('y', { proposedBy: 'Dirección' })], milestones: [] })).toBe('Propuestas: 2 tareas');
  });

  it('are grouped by what they came from, the newest first, and say where that was', () => {
    const groups = proposalGroups(plan, TODAY);
    expect(groups.map((g) => [g.line, g.milestones.map((m) => m.id), g.tasks.map((t) => t.id)])).toEqual([
      ['Del mensaje de Jaime · hoy', [], ['gestoria']],
      ['Del audio de Álvaro · ayer', ['huawei'], ['reels', 'mirar-huawei']],
    ]);
    expect(originLine({ kind: 'trello', messageId: null, by: 'Jaime', date: '2026-12-01', card: 'c1' }, TODAY)).toBe('De Trello, traído por Jaime · 1 dic');
    expect(originLine(null, TODAY)).toBeNull();
  });

  it('come ticked unless they came with a doubt', () => {
    expect([...initialTicks(plan)].sort()).toEqual(['task:mirar-huawei', 'task:reels']);
  });

  it('save what is ticked, with the person’s changes, and discard the rest', () => {
    const ticks = new Set([proposalKey('task', 'reels'), proposalKey('task', 'gestoria'), proposalKey('milestone', 'huawei')]);
    const answer = proposalAnswer(plan, ticks, { reels: { owner: { kind: 'agent', agentId: 'mk' }, due: '2026-12-22' }, gestoria: { milestone: 'android' } });
    expect(answer).toEqual({
      accept: [
        { id: 'reels', owner: { kind: 'agent', agentId: 'mk' }, due: '2026-12-22' },
        { id: 'gestoria', milestone: 'android' },
      ],
      discard: ['mirar-huawei'],
      acceptMilestones: ['huawei'],
      discardMilestones: [],
    });
  });

  it('take a task off a proposed milestone that is discarded with it', () => {
    const ticks = new Set([proposalKey('task', 'mirar-huawei')]);
    expect(proposalAnswer(plan, ticks, {}).accept).toEqual([{ id: 'mirar-huawei', milestone: null }]);
    expect(proposalAnswer(plan, ticks, {}).discardMilestones).toEqual(['huawei']);
  });

  it('name the main button by how many are kept', () => {
    expect(saveLabel(0)).toBe('Descartarlas todas');
    expect(saveLabel(3)).toBe('Guardar 3');
  });
});

describe('the engine’s answers', () => {
  it('shows the plan’s own refusals as they are, and anything else in the app’s words', () => {
    expect(planErrorText(new EngineError('not_allowed', 403, 'No puedes darle tareas a Marketing: no puedes hablar con ese agente.'))).toBe(
      'No puedes darle tareas a Marketing: no puedes hablar con ese agente.',
    );
    expect(planErrorText(new EngineError('bad_request', 400, 'title must be 1 to 200 characters'))).toBe('Ghostaff no ha podido hacerlo. Prueba otra vez en un momento.');
    expect(planErrorText(new EngineError('unreachable', 0, 'fetch failed'))).toMatch(/Sin conexión/);
    // A file the engine can't read carries a path and English: said as every screen says an error.
    expect(planErrorText(new EngineError('unreadable', 409, 'No puedo leer plan/tareas/x.md: bad indentation'))).toBe('Ghostaff no ha podido hacerlo. Prueba otra vez en un momento.');
    expect(planErrorText(new EngineError('proposal_gone', 409, '«x» ya no está entre las propuestas.'))).toBe('«x» ya no está entre las propuestas.');
  });

  it('knows when nothing can be written', () => {
    expect(planUnreachable(new EngineError('no_record', 409, 'this organisation has no record this engine reaches'))).toBe(true);
    expect(planUnreachable(new EngineError('plan_off', 503, 'the plan is not configured on this engine'))).toBe(true);
    expect(planUnreachable(new EngineError('not_found', 404, 'La tarea «x» ya no está en el plan.'))).toBe(false);
  });
});
