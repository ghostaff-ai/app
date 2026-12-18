import type { Agent, Decision, OrgMember, Plan } from '@ghostaff/shared';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import PlanTab from '@/app/(app)/(tabs)/plan';
import { setCacheOwner } from '@/lib/cache';
import { milestone, task } from '@/test/planFixtures';

// Plan, the third tab (roadmap.md, PR 2): the first day when there is nothing yet; then the strip that filters,
// the three states with their counts, Dirección's proposals on top of «Por hacer» with a dot, and on each
// task what the app knows of its agent (at work, a decision open for you) or its day.

let mockPlan: Plan = { milestones: [], tasks: [] };
let mockDesktop = false;
let mockWorking = new Set<string>();
let mockDecisions: Decision[] = [];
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

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listPlan: async () => mockListPlan(),
      listAgents: async () => agents,
      listMembers: async () => members,
      myAgentLevels: async () => ({ dir: 'talk', mk: 'talk', dev: 'talk' }),
      listThreads: async () => [{ id: 'g', kind: 'general' }],
      listWorkingAgents: async () => mockWorking,
      listOpenDecisions: async () => mockDecisions,
      listPendingActions: async () => [],
      listPhotoProposals: async () => [],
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
    Link: ({ children }: { children: unknown }) => children,
  };
});
jest.mock('@/components/SpacesMenu', () => ({ SpaceButton: () => null }));
jest.mock('@/lib/tabs', () => ({ useTabScreenTop: () => 0, useTabBarSpace: () => 0 }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => mockDesktop }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', name: 'Ghostaff', kind: 'company' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'http://engine', token: async () => 't' }) }));
jest.mock('@/lib/avatars', () => ({ useAvatars: () => ({ pathOf: () => null }), usePhotoUrl: () => null }));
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
const ask = { id: 'd1', question: '¿Cuántas veces por semana?', agent: { id: 'mk', name: 'Marketing', ghost: 'redes' }, answer: null, options: [], createdOn: '2026-12-18' } as unknown as Decision;

beforeEach(() => {
  setCacheOwner(null);
  setCacheOwner('u');
  mockDesktop = false;
  mockWorking = new Set();
  mockDecisions = [];
  mockPush.mockClear();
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
