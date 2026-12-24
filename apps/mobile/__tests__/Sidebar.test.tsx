import { fireEvent, render, screen } from '@testing-library/react-native';
import { Sidebar } from '@/components/Sidebar';

// The desktop's sidebar: each tab's tree open only under the tab you are in, and
// folded to a rail of its icons (resizable-panes.md, decision 2): every tab still
// there by its name, and the badge on Decisiones.

let mockPath = '/';
jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link,
  router: { push: jest.fn() },
  usePathname: () => mockPath,
  useGlobalSearchParams: () => ({}),
}));
const mockAgentsFor = jest.fn();
jest.mock('@/lib/hooks/useAgents', () => ({
  useAgents: (orgId: string | null) => {
    mockAgentsFor(orgId);
    return { items: orgId ? [{ id: 'a1', name: 'Finanzas', ghost: 'finanzas' }, { id: 'a2', name: 'Redes', ghost: 'redes' }] : [], reload: async () => {} };
  },
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({
  useActiveOrg: () => ({ active: { id: 'o1', name: 'Órdago', kind: 'company', logoPath: null, role: 'owner' } }),
}));
jest.mock('@/lib/profile/ProfileContext', () => ({ useProfile: () => ({ profile: { fullName: 'Ana Pérez' } }) }));
jest.mock('@/lib/hooks/useDecisions', () => ({
  useInbox: () => ({ decisions: [{ answer: null }, { answer: null }], reload: async () => {} }),
}));
jest.mock('@/lib/hooks/useTrays', () => ({
  useTrayCount: () => ({ count: 1, reload: async () => {} }),
  useTrays: (orgId: string | null) => ({
    trays: orgId ? [{ id: 't1', title: 'Facturas', agent: { name: 'Finanzas', ghost: 'finanzas' }, items: [{}, {}] }] : [],
    reload: async () => {},
  }),
}));
jest.mock('@/lib/hooks/usePrograms', () => ({
  usePrograms: (orgId: string | null) => ({
    programs: orgId
      ? [{ id: 'p1', name: 'La Mesa', agentId: 'a1', agent: { name: 'Productor', ghost: 'base' }, episodes: [{ progress: null }, { progress: { heard: true } }] }]
      : [],
    reload: async () => {},
  }),
}));
jest.mock('@/lib/avatars', () => ({ usePhoto: () => ({ url: null, failed: () => {} }) }));

beforeEach(() => {
  mockPath = '/';
  mockAgentsFor.mockClear();
});

describe('Sidebar', () => {
  it('opens Equipo’s agents under Equipo, and only them', async () => {
    mockPath = '/chat/a2';
    await render(<Sidebar />);
    expect(screen.getByTestId('sidebar-equipo-a1')).toBeTruthy();
    expect(screen.getByTestId('sidebar-equipo-a2').props['aria-current']).toBe('page');
    expect(screen.queryByTestId('sidebar-tree-decisiones')).toBeNull();
    expect(screen.queryByTestId('sidebar-tree-empresa')).toBeNull();
  });

  it('closes Equipo’s tree in Empresa and opens its sections, the page’s own', async () => {
    mockPath = '/empresa/conexiones/ia/anthropic';
    await render(<Sidebar />);
    expect(screen.queryByTestId('sidebar-tree-equipo')).toBeNull();
    // Agents are not even read while their tree is closed.
    expect(mockAgentsFor).toHaveBeenLastCalledWith(null);
    for (const name of ['Cerebro', 'IA', 'Herramientas', 'Personas']) expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByTestId('sidebar-empresa-ai').props['aria-current']).toBe('page');
  });

  it('opens the trays waiting under Decisiones', async () => {
    mockPath = '/decisiones';
    await render(<Sidebar />);
    expect(screen.getByTestId('sidebar-decisiones-t1')).toBeTruthy();
    expect(screen.getByText('Facturas')).toBeTruthy();
    expect(screen.queryByTestId('sidebar-tree-equipo')).toBeNull();
  });

  it('opens Escuchar’s programmes under Decisiones, first, with how many you haven’t heard', async () => {
    mockPath = '/programa/p1';
    await render(<Sidebar />);
    expect(screen.getByTestId('sidebar-decisiones-p1')).toBeTruthy();
    expect(screen.getByText('La Mesa')).toBeTruthy();
    expect(screen.getAllByTestId(/^sidebar-decisiones-/).map((n) => n.props.testID)).toEqual(['sidebar-decisiones-p1', 'sidebar-decisiones-t1']);
  });

  it('has Plan third, current on its pages, with no tree under it', async () => {
    mockPath = '/plan/tarea/web-nueva';
    await render(<Sidebar />);
    const links = screen.getAllByRole('link').map((l) => l.props.testID);
    expect(links.slice(0, 4)).toEqual(['sidebar-equipo', 'sidebar-decisiones', 'sidebar-plan', 'sidebar-empresa']);
    expect(screen.getByTestId('sidebar-plan').props['aria-current']).toBe('page');
    expect(screen.queryByTestId('sidebar-tree-plan')).toBeNull();
  });

  it('folds to a rail and opens again', async () => {
    await render(<Sidebar />);
    expect(screen.getByText('Equipo')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Plegar la barra lateral' }));

    expect(screen.queryByText('Equipo')).toBeNull();
    for (const name of ['Equipo', 'Plan', 'Empresa']) expect(screen.getByRole('link', { name })).toBeTruthy();
    // The rail holds the four tabs, never a tree.
    expect(screen.queryByTestId('sidebar-equipo-a1')).toBeNull();
    // The link's own label is all a screen reader hears of it, so the count goes in it.
    expect(screen.getByRole('link', { name: 'Decisiones, 3 te esperan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Órdago. Cambiar de espacio' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir la barra lateral' }));
    expect(screen.getByText('Equipo')).toBeTruthy();
  });
});
