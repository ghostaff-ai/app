import type { Agent, OrgMember, Plan } from '@ghostaff/shared';
import { isOverdue, ownerChoices, ownerInput, ownerKey, ownerLook, pickedOwner, taskSignal } from '@/lib/plan';
import {
  applyMove,
  boardPrefsKey,
  landingZone,
  laneKey,
  moveLock,
  movePatch,
  moveText,
  parseBoardPrefs,
  planLanes,
  planSummary,
  stateLock,
  undoPatch,
  withMoves,
  zoneAt,
} from '@/lib/planBoard';
import { milestone, task } from '@/test/planFixtures';

// The board you work on (plan-tab-v2.md, «A — the board»): what a move changes and how it is undone, the board by
// milestone, the header's line, a date that has passed, who may move what, and where a dragged card lands.

const TODAY = '2026-12-18';
const agent = (id: string, name: string) => ({ id, name, ghost: 'redes', isMain: false }) as Agent;

describe('a date that has passed', () => {
  it('is a due day before today on a task not done', () => {
    expect(isOverdue(task('a', { due: '2026-12-17' }), TODAY)).toBe(true);
    expect(isOverdue(task('a', { due: '2026-12-17', state: 'doing' }), TODAY)).toBe(true);
    expect(isOverdue(task('a', { due: TODAY }), TODAY)).toBe(false);
    expect(isOverdue(task('a', { due: '2026-12-17', state: 'done', done: '2026-12-18' }), TODAY)).toBe(false);
    expect(isOverdue(task('a'), TODAY)).toBe(false);
  });

  it('is what the card says on its right, unless its agent is at work or waits for you', () => {
    const late = task('a', { due: '2026-12-15' });
    expect(taskSignal(late, { working: new Set(), waiting: {} }, TODAY)).toEqual({ kind: 'late', text: '15 dic' });
    const atWork = task('b', { due: '2026-12-15', state: 'doing', owner: { kind: 'agent', agentId: 'mk', slug: 'marketing' } });
    expect(taskSignal(atWork, { working: new Set(['mk']), waiting: {} }, TODAY)).toEqual({ kind: 'working' });
    // Done: the day it was done, never late.
    expect(taskSignal(task('c', { due: '2026-12-15', state: 'done', done: '2026-12-16' }), { working: new Set(), waiting: {} }, TODAY)).toEqual({ kind: 'day', text: '16 dic' });
  });
});

describe('a move', () => {
  const t = task('ficha', { title: 'Ficha de Google Play', state: 'doing', milestone: 'android' });

  it('changes only what is different', () => {
    expect(movePatch(t, { state: 'done' })).toEqual({ state: 'done' });
    expect(movePatch(t, { milestone: 'legal' })).toEqual({ milestone: 'legal' });
    expect(movePatch(t, { state: 'done', milestone: 'android' })).toEqual({ state: 'done' });
    expect(movePatch(t, { state: 'todo', milestone: null })).toEqual({ state: 'todo', milestone: null });
  });

  it('is nothing when it lands where the card already is', () => {
    expect(movePatch(t, { state: 'doing' })).toBeNull();
    expect(movePatch(t, { state: 'doing', milestone: 'android' })).toBeNull();
    expect(movePatch(t, {})).toBeNull();
  });

  it('is undone by writing back what was there before, and only that', () => {
    expect(undoPatch(t, { state: 'done' })).toEqual({ state: 'doing' });
    expect(undoPatch(t, { milestone: null })).toEqual({ milestone: 'android' });
    expect(undoPatch(t, { state: 'todo', milestone: 'legal' })).toEqual({ state: 'doing', milestone: 'android' });
    // A task that was done goes back to done on the day it was, not today.
    const finished = task('x', { state: 'done', done: '2026-12-09' });
    expect(undoPatch(finished, { state: 'todo' })).toEqual({ state: 'done', done: '2026-12-09' });
    expect(undoPatch(finished, { milestone: 'legal' })).toEqual({ milestone: null });
  });

  it('shows at once as the engine will write it: done today, or no longer done', () => {
    expect(applyMove(t, { state: 'done' }, TODAY)).toMatchObject({ state: 'done', done: TODAY, milestone: 'android' });
    expect(applyMove(t, { state: 'done', done: '2026-12-09' }, TODAY)).toMatchObject({ state: 'done', done: '2026-12-09' });
    const finished = task('x', { state: 'done', done: '2026-12-09' });
    expect(applyMove(finished, { state: 'todo' }, TODAY)).toMatchObject({ state: 'todo', done: null });
    // Moved only to another milestone: its done day stays.
    expect(applyMove(finished, { milestone: 'legal' }, TODAY)).toMatchObject({ state: 'done', done: '2026-12-09', milestone: 'legal' });
  });

  it('shows a new day and a new owner at once, an agent not told yet', () => {
    const told = task('x', { due: '2026-12-20', owner: { kind: 'agent', agentId: 'mk', slug: 'marketing' }, agentToldAt: '2026-12-17T10:00:00Z' });
    expect(applyMove(told, { due: '2026-12-24' }, TODAY)).toEqual({ ...told, due: '2026-12-24' });
    expect(applyMove(told, { due: null }, TODAY).due).toBeNull();
    const fin = { kind: 'agent', agentId: 'fin', slug: 'finanzas' } as const;
    expect(applyMove(told, { owner: fin }, TODAY)).toEqual({ ...told, owner: fin, agentToldAt: null });
    expect(applyMove(told, { owner: null }, TODAY)).toMatchObject({ owner: null, agentToldAt: null });
    // The one who already had it: nothing about it changes.
    expect(applyMove(told, { owner: { kind: 'agent', agentId: 'mk', slug: 'Marketing' } }, TODAY).agentToldAt).toBe('2026-12-17T10:00:00Z');
  });

  it('overlays the moves still on their way on the plan as read', () => {
    const plan: Plan = { milestones: [], tasks: [t, task('other')] };
    const shown = withMoves(plan, { ficha: { state: 'done' }, gone: { state: 'todo' } }, TODAY);
    expect(shown.tasks.map((x) => [x.id, x.state])).toEqual([
      ['ficha', 'done'],
      ['other', 'todo'],
    ]);
    expect(withMoves(plan, {}, TODAY)).toBe(plan);
  });

  it('says what it did, short', () => {
    const milestones = [milestone('android', { title: 'Android en la tienda' }), milestone('legal', { title: 'Base legal' })];
    expect(moveText(t, { state: 'done' }, milestones)).toBe('«Ficha de Google Play» movida a Hechas');
    expect(moveText(t, { milestone: 'legal' }, milestones)).toBe('«Ficha de Google Play» movida a «Base legal»');
    expect(moveText(t, { state: 'todo', milestone: null }, milestones)).toBe('«Ficha de Google Play» movida a Por hacer y a Sin hito');
    const long = task('l', { title: 'Asesoría legal: contratarla y firmar los términos de uso' });
    expect(moveText(long, { state: 'doing' }, milestones)).toBe('«Asesoría legal: contratarla y firmar lo…» movida a En marcha');
  });
});

describe('who a task is given to in the picker', () => {
  const agents = [agent('mk', 'Marketing')];
  const members: OrgMember[] = [{ userId: 'u', displayName: 'Jaime', role: 'owner' }];
  const choices = ownerChoices('u', members, agents, { mk: 'talk' });

  it('is the task’s owner as the plan names them, drawn the same and sent back as it was picked', () => {
    expect(choices).toHaveLength(2);
    for (const c of choices) {
      const owner = pickedOwner(c);
      expect(ownerLook(owner, agents, members)).toEqual(c.look);
      expect(ownerKey(owner)).toBe(c.key);
      expect(ownerInput(owner)).toEqual(c.input);
    }
    // By their name, not by «Yo», the picker's word for you.
    expect(pickedOwner(choices[0]!)).toEqual({ kind: 'person', userId: 'u', name: 'Jaime' });
  });

  it('is nobody when the one picked is taken off', () => {
    expect(pickedOwner(null)).toBeNull();
  });
});

describe('who may move a card', () => {
  const agents = [agent('mk', 'Marketing'), agent('fin', 'Finanzas')];
  const levels = { mk: 'talk', fin: 'read' } as const;

  it('anyone, a task of a person or of nobody', () => {
    expect(moveLock(task('a'), agents, levels)).toBeNull();
    expect(moveLock(task('a', { owner: { kind: 'person', userId: 'u2', name: 'Álvaro' } }), agents, levels)).toBeNull();
  });

  it('only who may talk to the agent that holds it, as the engine checks', () => {
    expect(moveLock(task('a', { owner: { kind: 'agent', agentId: 'mk', slug: 'marketing' } }), agents, levels)).toBeNull();
    expect(moveLock(task('a', { title: 'Cerrar las cuentas', owner: { kind: 'agent', agentId: 'fin', slug: 'finanzas' } }), agents, levels)).toBe(
      '«Cerrar las cuentas» es de Finanzas, y no puedes hablar con ese agente.',
    );
    // An agent the person can't even see is not one they may talk to.
    expect(moveLock(task('a', { title: 'X', owner: { kind: 'agent', agentId: 'hidden', slug: 'legal' } }), agents, levels)).toBe('«X» es de Legal, y no puedes hablar con ese agente.');
    // A file naming no agent of the organisation: the engine doesn't check it either.
    expect(moveLock(task('a', { owner: { kind: 'agent', agentId: null, slug: 'viejo' } }), agents, levels)).toBeNull();
  });
});

describe('a task that mirrors a plan of the code', () => {
  const source = { repo: 'ghostaff-ai/app', plan: 'plan-tab-v2', stage: 'ongoing' as const };

  it('has its state locked, and only its state: an agent you can’t talk to still locks all of it', () => {
    expect(stateLock(task('a', { source }))).toBe('Se mueve con el código.');
    expect(stateLock(task('a'))).toBeNull();
    expect(moveLock(task('a', { source }), [], {})).toBeNull();
    expect(moveLock(task('a', { source, title: 'X', owner: { kind: 'agent', agentId: 'hidden', slug: 'legal' } }), [], {})).toBe('«X» es de Legal, y no puedes hablar con ese agente.');
  });

  const zones = [
    { key: 'col:todo', rect: { x: 0, y: 100, width: 300, height: 400 }, target: { state: 'todo' as const } },
    { key: 'col:doing', rect: { x: 310, y: 100, width: 300, height: 400 }, target: { state: 'doing' as const } },
    { key: 'chip:android', rect: { x: 0, y: 0, width: 170, height: 64 }, target: { milestone: 'android' } },
    { key: 'lane:a', rect: { x: 0, y: 600, width: 900, height: 300 }, target: { milestone: 'a' } },
    { key: 'lane:a:todo', rect: { x: 0, y: 650, width: 300, height: 200 }, target: { state: 'todo' as const, milestone: 'a' } },
    { key: 'lane:a:doing', rect: { x: 310, y: 650, width: 300, height: 200 }, target: { state: 'doing' as const, milestone: 'a' } },
  ];
  const mirrored = task('plan', { source, state: 'doing' });

  it('is refused on another state’s column', () => {
    expect(landingZone(mirrored, zones, { x: 50, y: 120 })).toBeNull();
    expect(landingZone(task('own', { state: 'doing' }), zones, { x: 50, y: 120 })?.key).toBe('col:todo');
  });

  it('lands on a milestone, and on a block of «Por hito», taking the milestone and never a state', () => {
    expect(landingZone(mirrored, zones, { x: 20, y: 20 })?.key).toBe('chip:android');
    expect(landingZone(mirrored, zones, { x: 400, y: 700 })?.key).toBe('lane:a:doing');
    // Over the block's column of another state, what takes it is the block itself.
    expect(landingZone(mirrored, zones, { x: 20, y: 700 })?.key).toBe('lane:a');
    expect(movePatch(mirrored, landingZone(mirrored, zones, { x: 20, y: 700 })!.target)).toEqual({ milestone: 'a' });
  });
});

describe('the header', () => {
  it('says how many milestones are open and how many tasks are in progress', () => {
    const plan: Plan = {
      milestones: [milestone('a'), milestone('b'), milestone('c', { closed: true }), milestone('d', { proposal: true })],
      tasks: [task('1', { state: 'doing' }), task('2', { state: 'doing' }), task('3', { state: 'doing', proposal: true }), task('4')],
    };
    expect(planSummary(plan)).toBe('2 hitos abiertos · 2 tareas en marcha');
    expect(planSummary({ milestones: [milestone('a')], tasks: [task('1', { state: 'doing' })] })).toBe('1 hito abierto · 1 tarea en marcha');
    expect(planSummary({ milestones: [], tasks: [task('1')] })).toBe('Ningún hito abierto · Nada en marcha');
  });
});

describe('the board by milestone', () => {
  const plan: Plan = {
    milestones: [
      milestone('legal', { title: 'Base legal', month: '2027-01', due: '2027-01-15' }),
      milestone('android', { title: 'Android en la tienda', due: '2026-12-24', note: 'Va bien.' }),
      milestone('viejo', { closed: true }),
      milestone('quizas', { proposal: true }),
    ],
    tasks: [
      task('a', { milestone: 'android', state: 'done', done: '2026-12-10' }),
      task('b', { milestone: 'android', state: 'doing' }),
      task('c', { milestone: 'android', proposal: true }),
      task('d', { milestone: null }),
      task('e', { milestone: 'gone' }),
      task('f', { milestone: 'viejo' }),
    ],
  };

  it('has a block per open milestone, in the strip’s order, then «Sin hito»', () => {
    const lanes = planLanes(plan, TODAY);
    expect(lanes.map((l) => [l.key, l.title, l.when, l.count])).toEqual([
      ['hito:android', 'Android en la tienda', 'Diciembre · Antes del 24 dic', '1 de 2 hechas'],
      ['hito:legal', 'Base legal', 'Enero 2027 · Antes del 15 ene', '0 de 0 hechas'],
      ['sin-hito', 'Sin hito', null, '2 tareas'],
    ]);
    expect(lanes[0]!.note).toBe('Va bien.');
    expect(lanes[0]!.progress).toEqual({ done: 1, total: 2 });
    expect(lanes[2]!.progress).toBeNull();
  });

  it('puts each accepted task in its block’s state column; one whose milestone is gone has none', () => {
    const [android, , none] = planLanes(plan, TODAY);
    expect(android!.columns.doing.map((t) => t.id)).toEqual(['b']);
    expect(android!.columns.done.map((t) => t.id)).toEqual(['a']);
    expect(android!.columns.todo).toEqual([]);
    expect(none!.columns.todo.map((t) => t.id)).toEqual(['d', 'e']);
  });

  it('keys a block so that no milestone’s id can be taken for «Sin hito»', () => {
    expect(laneKey('none')).toBe('hito:none');
    expect(laneKey(null)).toBe('sin-hito');
  });
});

describe('the board as the person left it', () => {
  it('reads back what was kept, and nothing it doesn’t understand', () => {
    expect(parseBoardPrefs(JSON.stringify({ view: 'milestone', folded: ['hito:a', 'sin-hito'] }))).toEqual({ view: 'milestone', folded: ['hito:a', 'sin-hito'] });
    expect(parseBoardPrefs(JSON.stringify({ view: 'state' }))).toEqual({ view: 'state', folded: [] });
    expect(parseBoardPrefs(JSON.stringify({ view: 'gantt', folded: [1, 'hito:a'] }))).toEqual({ view: 'state', folded: ['hito:a'] });
    expect(parseBoardPrefs('not json')).toBeNull();
    expect(parseBoardPrefs(null)).toBeNull();
  });

  it('is kept per person and organisation', () => {
    expect(boardPrefsKey('u', 'o')).toBe('ghostaff.planBoard.u:o');
  });
});

describe('where a dragged card lands', () => {
  const zones = [
    { key: 'col:todo', rect: { x: 0, y: 100, width: 300, height: 400 }, target: { state: 'todo' as const } },
    { key: 'col:doing', rect: { x: 310, y: 100, width: 300, height: 400 }, target: { state: 'doing' as const } },
    { key: 'chip:android', rect: { x: 0, y: 0, width: 170, height: 64 }, target: { milestone: 'android' } },
    // A lane's header inside its block: the smaller one wins.
    { key: 'lane:a', rect: { x: 0, y: 600, width: 900, height: 300 }, target: { milestone: 'a' } },
    { key: 'lane:a:todo', rect: { x: 0, y: 650, width: 300, height: 200 }, target: { state: 'todo' as const, milestone: 'a' } },
  ];

  it('is the zone under the pointer, the innermost when they nest', () => {
    expect(zoneAt(zones, { x: 50, y: 120 })?.key).toBe('col:todo');
    expect(zoneAt(zones, { x: 400, y: 499 })?.key).toBe('col:doing');
    expect(zoneAt(zones, { x: 20, y: 20 })?.key).toBe('chip:android');
    expect(zoneAt(zones, { x: 20, y: 700 })?.key).toBe('lane:a:todo');
    expect(zoneAt(zones, { x: 500, y: 620 })?.key).toBe('lane:a');
  });

  it('is nowhere between zones', () => {
    expect(zoneAt(zones, { x: 305, y: 200 })).toBeNull();
    expect(zoneAt(zones, { x: 2000, y: 2000 })).toBeNull();
  });
});
