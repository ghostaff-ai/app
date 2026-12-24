import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Agent, AgentLevel, Decision, OrgMember, Plan, PlanTask } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import PlanTab from '@/app/(app)/(tabs)/plan';
import { setCacheOwner } from '@/lib/cache';
import { milestone, task } from '@/test/planFixtures';

// Plan, the third tab (roadmap.md, PR 2): the first day when there is nothing yet; then the strip that filters,
// the three states with their counts, Dirección's proposals on top of «Por hacer» with a dot, and on each
// task what the app knows of its agent (at work, a decision open for you) or its day. And the board you work on
// (plan-tab-v2.md, «A»): «Mover» on each card, the bar that says what moved with «Deshacer», the move that fails
// and goes back, the card the person can't move, «Por hito», and «Nuevo hito» always at hand.

let mockPlan: Plan = { milestones: [], tasks: [] };
let mockDesktop = false;
let mockWorking = new Set<string>();
let mockDecisions: Decision[] = [];
let mockLevels: Record<string, AgentLevel> = {};
const agents = [
  { id: 'dir', name: 'Dirección', ghost: 'secretaria', isMain: true },
  { id: 'mk', name: 'Marketing', ghost: 'redes', isMain: false },
  { id: 'dev', name: 'Desarrollo', ghost: 'productor', isMain: false },
] as Agent[];
const members: OrgMember[] = [
  { userId: 'u', displayName: 'Jaime', role: 'owner' },
  { userId: 'u2', displayName: 'Álvaro', role: 'owner' },
];
const mockPush = jest.fn();
const mockListPlan = jest.fn(async (): Promise<Plan> => mockPlan);
const mockUpdate = jest.fn(async (..._a: unknown[]) => {});

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listPlan: async () => mockListPlan(),
      listAgents: async () => agents,
      listMembers: async () => members,
      myAgentLevels: async () => mockLevels,
      updatePlanTask: (...a: unknown[]) => mockUpdate(...a),
      listThreads: async () => [{ id: 'g', kind: 'general' }],
      listWorkingAgents: async () => mockWorking,
      listOpenDecisions: async () => mockDecisions,
      listPendingActions: async () => [],
      listPhotoProposals: async () => [],
      listHeldQuestions: async () => [],
    },
    { real: ['sortInbox'] },
  ),
);
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return {
    useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]),
    useLocalSearchParams: () => ({}),
    router: { push: (...a: unknown[]) => mockPush(...a), navigate: jest.fn() },
    Link: jest.requireActual('../test/routerLink').Link,
  };
});
jest.mock('@/components/SpacesMenu', () => ({ SpaceButton: () => null }));
jest.mock('@/lib/tabs', () => ({ useTabScreenTop: () => 0, useTabBarSpace: () => 0 }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => mockDesktop }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', name: 'Ghostaff', kind: 'company' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => {
  const engine = { url: 'http://engine', token: async () => 't' };
  return { useEngine: () => engine };
});
jest.mock('@/lib/avatars', () => ({ useAvatars: () => ({ pathOf: () => null }), usePhoto: () => ({ url: null, failed: () => {} }) }));
jest.mock('@/lib/format', () => ({ ...jest.requireActual('@/lib/format'), todayIso: () => '2026-12-18' }));

const audio = { kind: 'audio' as const, messageId: 'm1', by: 'Álvaro', date: '2026-12-17', card: null };
const board: Plan = {
  milestones: [milestone('android', { title: 'Android en la tienda', due: '2026-12-24', note: 'Va bien si la ficha está el viernes.' }), milestone('clientes', { title: 'Primeros 10 clientes', month: '2027-02' })],
  tasks: [
    task('reels', { title: 'Reels del lanzamiento', proposal: true, proposedBy: 'Dirección', origin: audio, milestone: 'android' }),
    task('gestoria', { title: 'Pedir el cierre a la gestoría', proposal: true, proposedBy: 'Dirección', origin: audio }),
    task('llamar', { title: 'Llamar a las 3 pymes', owner: { kind: 'person', userId: 'u', name: 'Jaime' }, milestone: 'clientes', due: '2026-12-21' }),
    task('build', { title: 'Build de Android', state: 'doing', owner: { kind: 'agent', agentId: 'dev', slug: 'desarrollo' }, milestone: 'android' }),
    task('posts', { title: 'Calendario de posts', state: 'doing', owner: { kind: 'agent', agentId: 'mk', slug: 'marketing' }, milestone: 'clientes' }),
    task('cuenta', { title: 'Cuenta de Google Play', state: 'done', done: '2026-12-09', owner: { kind: 'person', userId: 'u2', name: 'Álvaro' }, milestone: 'android' }),
  ],
};
/** What the engine does with a move: the task's file changes, and the plan read after it has it. */
const engineWrites = (id: string, patch: Partial<PlanTask>) => {
  mockPlan = { ...mockPlan, tasks: mockPlan.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) };
};
const ask = { id: 'd1', question: '¿Cuántas veces por semana?', agent: { id: 'mk', name: 'Marketing', ghost: 'redes' }, answer: null, options: [], createdOn: '2026-12-18' } as unknown as Decision;

beforeEach(() => {
  setCacheOwner(null);
  setCacheOwner('u');
  mockDesktop = false;
  mockWorking = new Set();
  mockDecisions = [];
  mockLevels = { dir: 'talk', mk: 'talk', dev: 'talk' };
  mockPush.mockClear();
  mockUpdate.mockReset();
  mockUpdate.mockImplementation(async (...a: unknown[]) => engineWrites(a[2] as string, a[3] as Partial<PlanTask>));
  void AsyncStorage.clear();
  mockListPlan.mockImplementation(async () => mockPlan);
});

describe('Plan, the first day', () => {
  it('says what the tab is for and offers Dirección, Trello and a milestone', async () => {
    mockPlan = { milestones: [], tasks: [] };
    await render(<PlanTab />);
    expect(await screen.findByText('Aquí verás hacia dónde va tu empresa')).toBeTruthy();
    expect(screen.getByText(/habléis de planes en/)).toBeTruthy();

    await fireEvent.press(await screen.findByTestId('plan-tell'));
    expect(mockPush).toHaveBeenLastCalledWith('/chat/dir');
    await fireEvent.press(screen.getByTestId('plan-trello'));
    expect(mockPush).toHaveBeenLastCalledWith('/plan/trello');
    await fireEvent.press(screen.getByTestId('plan-first-milestone'));
    expect(mockPush).toHaveBeenLastCalledWith('/plan/hito');
  });
});

describe('Plan, unread', () => {
  it('says it couldn’t read the plan, never the first day', async () => {
    mockListPlan.mockImplementation(async () => {
      throw new Error('Failed to fetch');
    });
    await render(<PlanTab />);
    expect(await screen.findByText('No hemos podido cargar el plan')).toBeTruthy();
    expect(screen.queryByTestId('plan-first-day')).toBeNull();
    expect(screen.getByText('Reintentar')).toBeTruthy();
  });
});

describe('Plan, the board', () => {
  it('opens on «Por hacer» with Dirección’s proposals in one card on top and a dot on the tab', async () => {
    mockPlan = board;
    await render(<PlanTab />);
    const card = await screen.findByTestId('plan-proposals');
    expect(within(card).getByText('Dirección propone 2 tareas')).toBeTruthy();
    expect(within(card).getByText('Del audio de Álvaro · ayer')).toBeTruthy();
    expect(screen.getByTestId('plan-tab-todo-dot')).toBeTruthy();
    // Proposals are not on the board: one task to do, the person's, with its milestone and day.
    expect(screen.getByTestId('plan-task-llamar')).toBeTruthy();
    expect(screen.queryByTestId('plan-task-reels')).toBeNull();
    expect(screen.getByText('Jaime · Primeros 10 clientes')).toBeTruthy();
    expect(screen.getByText('lun 21')).toBeTruthy();

    await fireEvent.press(within(card).getByTestId('plan-review'));
    expect(mockPush).toHaveBeenLastCalledWith('/plan/propuestas');
  });

  it('says on an agent’s task in progress whether it is at work or waits for you', async () => {
    mockPlan = board;
    mockWorking = new Set(['dev', 'mk']);
    mockDecisions = [ask];
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-tab-doing'));
    expect(within(screen.getByTestId('plan-task-build')).getByText('Trabajando')).toBeTruthy();
    expect(await within(screen.getByTestId('plan-task-posts')).findByText('Te espera')).toBeTruthy();
    expect(screen.queryByTestId('plan-proposals')).toBeNull();
  });

  it('filters by a milestone on the strip, with its line, and leaves its name off the tasks', async () => {
    mockPlan = board;
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-strip-android'));
    expect(screen.getByText('Antes del 24 dic')).toBeTruthy();
    expect(screen.getByText('1 de 2 hechas')).toBeTruthy();
    expect(screen.getByText('Va bien si la ficha está el viernes.')).toBeTruthy();
    // Only the proposal that goes to it, and none of the other milestone's tasks.
    expect(within(screen.getByTestId('plan-proposals')).getByText('Dirección propone 1 tarea')).toBeTruthy();
    expect(screen.queryByTestId('plan-task-llamar')).toBeNull();
    // The proposal is what there is to do here: no «nothing to do».
    expect(screen.queryByText('Nada por hacer aquí.')).toBeNull();

    await fireEvent.press(screen.getByTestId('plan-tab-done'));
    expect(screen.getByTestId('plan-task-cuenta')).toBeTruthy();
    expect(screen.getByText('Álvaro')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('plan-new'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/plan/nueva', params: { hito: 'android' } });
  });

  it('counts each state under the filter', async () => {
    mockPlan = board;
    await render(<PlanTab />);
    await screen.findByTestId('plan-proposals');
    expect(screen.getByRole('radio', { name: 'Por hacer, 1, hay propuestas' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'En marcha, 2' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Hechas, 1' })).toBeTruthy();
  });

  it('shows the three states as columns on a desktop', async () => {
    mockPlan = board;
    mockDesktop = true;
    await render(<PlanTab />);
    const todo = await screen.findByTestId('plan-column-todo');
    expect(within(todo).getByTestId('plan-proposals')).toBeTruthy();
    expect(within(todo).getByTestId('plan-task-llamar')).toBeTruthy();
    expect(within(screen.getByTestId('plan-column-doing')).getByTestId('plan-task-build')).toBeTruthy();
    expect(within(screen.getByTestId('plan-column-done')).getByTestId('plan-task-cuenta')).toBeTruthy();
  });
});

describe('Plan, moving a card', () => {
  const engine = expect.objectContaining({ url: 'http://engine' });

  it('opens «Mover» from the state icon, with the state it is in ticked and its milestone', async () => {
    mockPlan = board;
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-move-llamar'));
    const sheet = screen.getByTestId('plan-move-sheet');
    expect(within(sheet).getByText('Llamar a las 3 pymes')).toBeTruthy();
    expect(within(sheet).getByRole('radio', { name: 'Por hacer' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(within(sheet).getByRole('radio', { name: 'Hechas' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(within(sheet).getByText('Primeros 10 clientes')).toBeTruthy();
  });

  it('opens it with a long press on the card too', async () => {
    mockPlan = board;
    await render(<PlanTab />);
    await fireEvent(await screen.findByTestId('plan-task-llamar'), 'longPress');
    expect(screen.getByTestId('plan-move-sheet')).toBeTruthy();
  });

  it('moves the card at once, says so with «Deshacer», and undoes by writing back what was there', async () => {
    mockPlan = board;
    // The engine answers when the test says: until then, what shows is the move on its way.
    let made: () => void = () => {};
    const slow = (...a: unknown[]) =>
      new Promise<void>((resolve) => {
        made = () => {
          engineWrites(a[2] as string, a[3] as Partial<PlanTask>);
          resolve();
        };
      });
    mockUpdate.mockImplementationOnce(slow).mockImplementationOnce(slow);
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-move-llamar'));
    await fireEvent.press(screen.getByTestId('plan-move-state-done'));

    // Before the engine answers, the card is already in Hechas.
    expect(mockUpdate).toHaveBeenLastCalledWith(engine, 'o', 'llamar', { state: 'done' });
    expect(screen.queryByTestId('plan-task-llamar')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Hechas, 2' })).toBeTruthy();
    expect(within(screen.getByTestId('plan-move-bar')).getByText('«Llamar a las 3 pymes» movida a Hechas')).toBeTruthy();

    await act(async () => made());
    expect(screen.queryByTestId('plan-task-llamar')).toBeNull();

    await fireEvent.press(screen.getByTestId('plan-move-undo'));
    expect(mockUpdate).toHaveBeenLastCalledWith(engine, 'o', 'llamar', { state: 'todo' });
    expect(screen.getByTestId('plan-task-llamar')).toBeTruthy();
    expect(screen.queryByTestId('plan-move-bar')).toBeNull();
    await act(async () => made());
    expect(screen.getByTestId('plan-task-llamar')).toBeTruthy();
  });

  it('changes its milestone from the sheet', async () => {
    mockPlan = board;
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-move-llamar'));
    await fireEvent.press(screen.getByTestId('plan-move-milestone'));
    await fireEvent.press(screen.getByTestId('plan-milestone-android'));
    expect(mockUpdate).toHaveBeenLastCalledWith(engine, 'o', 'llamar', { milestone: 'android' });
    expect(screen.getByText('«Llamar a las 3 pymes» movida a «Android en la tienda»')).toBeTruthy();
  });

  it('puts the card back and says why when the engine refuses', async () => {
    mockPlan = board;
    mockUpdate.mockImplementationOnce(async () => {
      throw new EngineError('not_allowed', 403, '«Llamar a las 3 pymes» es de Marketing, y no puedes hablar con ese agente.');
    });
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-move-llamar'));
    await fireEvent.press(screen.getByTestId('plan-move-state-doing'));
    expect(await screen.findByText('No se ha movido. «Llamar a las 3 pymes» es de Marketing, y no puedes hablar con ese agente.')).toBeTruthy();
    expect(screen.getByTestId('plan-task-llamar')).toBeTruthy();
    expect(screen.queryByTestId('plan-move-undo')).toBeNull();
  });

  it('says why a card held by an agent the person can’t talk to doesn’t move, and offers nothing', async () => {
    mockPlan = board;
    mockLevels = { dir: 'talk', mk: 'talk', dev: 'read' };
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-tab-doing'));
    await fireEvent.press(screen.getByTestId('plan-move-build'));
    expect(await screen.findByText('«Build de Android» es de Desarrollo, y no puedes hablar con ese agente.')).toBeTruthy();
    expect(screen.queryByTestId('plan-move-state-done')).toBeNull();
  });

  it('opens «Mover» from a desktop card’s menu, the way without a mouse', async () => {
    mockPlan = board;
    mockDesktop = true;
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-move-build'));
    await fireEvent.press(screen.getByTestId('plan-move-state-done'));
    expect(mockUpdate).toHaveBeenLastCalledWith(engine, 'o', 'build', { state: 'done' });
    expect(within(screen.getByTestId('plan-column-done')).getByTestId('plan-task-build')).toBeTruthy();
  });
});

describe('Plan, a task that mirrors a plan of the code', () => {
  const mirrored: Plan = {
    ...board,
    tasks: board.tasks.map((t) => (t.id === 'llamar' ? { ...t, source: { repo: 'ghostaff-ai/app', plan: 'llamadas', stage: 'ongoing' as const } } : t)),
  };

  it.each([
    ['a phone’s list', false, 'state'],
    ['a desktop column', true, 'state'],
    ['a row of «Por hito» on a phone', false, 'milestone'],
  ])('carries the code’s mark, and says it, on %s', async (_, desktop, view) => {
    mockPlan = mirrored;
    mockDesktop = desktop;
    await render(<PlanTab />);
    if (view === 'milestone') await fireEvent.press(await screen.findByTestId('plan-view'));
    const card = await screen.findByTestId('plan-task-llamar');
    expect(card.props.accessibilityLabel).toContain('Se mueve con el código');
    expect(screen.getAllByTestId('plan-code-mark', { includeHiddenElements: true })).toHaveLength(1);
  });
});

describe('Plan, a date that has passed', () => {
  it('shows in red with a clock on a task not done', async () => {
    mockPlan = { ...board, tasks: [...board.tasks, task('tarde', { title: 'Ficha de Google Play', due: '2026-12-15' })] };
    await render(<PlanTab />);
    const card = await screen.findByTestId('plan-task-tarde');
    expect(within(card).getByTestId('plan-signal-late')).toBeTruthy();
    expect(within(card).getByText('15 dic')).toBeTruthy();
  });
});

describe('Plan, by milestone', () => {
  it('on a desktop shows a block per milestone with its three states, folds one and keeps it on the device', async () => {
    mockPlan = board;
    mockDesktop = true;
    await render(<PlanTab />);
    expect(await screen.findByText('2 hitos abiertos · 2 tareas en marcha')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-view-milestone'));

    const android = screen.getByTestId('plan-lane-hito:android');
    expect(within(android).getByText('Android en la tienda')).toBeTruthy();
    expect(within(android).getByText('Diciembre · Antes del 24 dic')).toBeTruthy();
    expect(within(android).getByText('1 de 2 hechas')).toBeTruthy();
    expect(within(within(android).getByTestId('plan-drop-lane:hito:android:doing')).getByTestId('plan-task-build')).toBeTruthy();
    expect(within(screen.getByTestId('plan-lane-hito:clientes')).getByTestId('plan-task-llamar')).toBeTruthy();
    expect(screen.getByTestId('plan-lane-sin-hito')).toBeTruthy();
    // The proposals don't disappear in this view.
    expect(screen.getByTestId('plan-proposals')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('plan-lane-fold-hito:android'));
    expect(within(screen.getByTestId('plan-lane-hito:android')).queryByTestId('plan-task-build')).toBeNull();
    await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem('ghostaff.planBoard.u:o'))!)).toEqual({ view: 'milestone', folded: ['hito:android'] }));
  });

  it('opens as the person left it', async () => {
    mockPlan = board;
    mockDesktop = true;
    await AsyncStorage.setItem('ghostaff.planBoard.u:o', JSON.stringify({ view: 'milestone', folded: ['hito:clientes'] }));
    await render(<PlanTab />);
    expect(await screen.findByTestId('plan-lane-hito:android')).toBeTruthy();
    expect(within(screen.getByTestId('plan-lane-hito:clientes')).queryByTestId('plan-task-llamar')).toBeNull();
  });

  it('on a phone is a list per milestone, each row with its state button', async () => {
    mockPlan = board;
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-view'));
    const android = screen.getByTestId('plan-lane-hito:android');
    expect(within(android).getByText('1 de 2')).toBeTruthy();
    expect(within(android).getByTestId('plan-task-build')).toBeTruthy();
    // No task without a milestone: no «Sin hito».
    expect(screen.queryByTestId('plan-lane-sin-hito')).toBeNull();
    await fireEvent.press(within(android).getByTestId('plan-move-cuenta'));
    expect(within(screen.getByTestId('plan-move-sheet')).getByRole('radio', { name: 'Hechas' }).props.accessibilityState).toMatchObject({ checked: true });
  });
});

describe('Plan, a new milestone', () => {
  it('is a dashed tile at the end of the strip on a phone, which opens the form', async () => {
    mockPlan = board;
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-strip-new'));
    expect(mockPush).toHaveBeenLastCalledWith('/plan/hito');
  });

  it('is a button by «Nueva tarea» on a desktop, which opens the form as a dialog', async () => {
    mockPlan = board;
    mockDesktop = true;
    await render(<PlanTab />);
    await fireEvent.press(await screen.findByTestId('plan-new-milestone'));
    const dialog = screen.getByTestId('plan-milestone-dialog');
    expect(within(dialog).getByText('Nuevo hito')).toBeTruthy();
    expect(within(dialog).getByTestId('plan-milestone-title')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
