import type { AiUsageDay, Connection, OrgSecret } from '@ghostaff/shared';
import { madridMonth } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import Empresa from '@/app/(app)/(tabs)/empresa';

type Space = { id: string; slug: string; name: string; kind: 'personal' | 'company'; role: 'owner' | 'member'; displayName: string };
let mockActive: Space;

jest.mock('@/lib/tabs', () => ({ useTabScreenTop: () => 0 }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) }, Link: ({ children }: { children: unknown }) => children, useFocusEffect: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: mockActive, organizations: [mockActive] }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: null, signOut: jest.fn() }) }));
jest.mock('@/lib/hooks/useChat', () => ({ useMembers: () => ({ members: [], reload: jest.fn() }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [{ id: 'f', name: 'Finanzas', secrets: {} }, { id: 'r', name: 'Redes', secrets: {} }], loading: false, error: null, reload: jest.fn() }) }));
let mockConnections: Connection[];
let mockUsage: { rows: AiUsageDay[]; month: string; loaded: boolean; error: boolean; reload: jest.Mock };
let mockSecrets: OrgSecret[];
jest.mock('@/lib/hooks/useConnections', () => ({
  useConnections: () => ({ items: mockConnections, loaded: true, error: null, reload: jest.fn() }),
  useMonthAiUsage: () => mockUsage,
  useAiUsage: () => ({ rows: [], reload: jest.fn() }),
  useAiPick: () => ({ pick: null, choose: jest.fn() }),
  useEngine: () => null,
}));
jest.mock('@/lib/hooks/useOrgSecrets', () => ({ useOrgSecrets: () => ({ items: mockSecrets, loaded: true, error: null, reload: jest.fn() }) }));
jest.mock('@/lib/hooks/useExternalParties', () => ({ useExternalParties: () => ({ items: [], loaded: true }) }));
jest.mock('@/components/chat/Message', () => ({ Avatar: () => null }));

const conn = (p: Partial<Connection>): Connection => ({
  id: 'x',
  orgId: 'c1',
  kind: 'account',
  provider: 'google',
  method: 'oauth',
  hint: '',
  settings: {},
  agentId: null,
  status: 'ok',
  statusReason: null,
  checkedAt: '',
  connectedByName: 'Ana',
  updatedAt: '',
  position: 0,
  label: null,
  limits: {},
  lastUsedAt: null, forAgents: true,
  ...p,
});
const day = (p: Partial<AiUsageDay>): AiUsageDay => ({
  connectionId: 'key',
  agentId: 'f',
  day: `${madridMonth()}-01`,
  uses: 1,
  failures: 0,
  tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  costUsd: 1,
  lastAt: '',
  ...p,
});
const company: Space = { id: 'c1', slug: 'ordago', name: 'Órdago', kind: 'company', role: 'owner', displayName: 'Jaime' };

beforeEach(() => {
  mockActive = company;
  mockConnections = [];
  mockSecrets = [];
  mockUsage = { rows: [], month: madridMonth(), loaded: true, error: false, reload: jest.fn() };
  mockPush.mockClear();
});

describe('Empresa', () => {
  it('offers to invite into a company you own', async () => {
    mockActive = { id: 'c1', slug: 'ordago', name: 'Órdago', kind: 'company', role: 'owner', displayName: 'Jaime' };
    await render(<Empresa />);
    expect(screen.getByRole('button', { name: /Invitar a alguien/ })).toBeOnTheScreen();
  });

  it('does not offer it in your personal space, where nobody can be invited', async () => {
    mockActive = { id: 'p1', slug: 'personal', name: 'Personal', kind: 'personal', role: 'owner', displayName: 'Jaime' };
    await render(<Empresa />);
    expect(screen.queryByRole('button', { name: /Invitar a alguien/ })).toBeNull();
  });

  it('ends with «Tu cuenta», which opens your photo and channels on a screen of their own', async () => {
    await render(<Empresa />);
    expect(screen.queryByText('Poner una foto de perfil')).toBeNull();
    fireEvent.press(screen.getByTestId('open-account'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/cuenta');
  });
});

describe('Gasto en IA', () => {
  it('says this month’s total in dollars, approximately, and each agent’s share, the most first', async () => {
    mockUsage.rows = [day({ costUsd: 2.5 }), day({ agentId: 'r', costUsd: 10 }), day({ agentId: null, costUsd: 0.5 }), day({ day: '2020-01-01', costUsd: 99 })];
    await render(<Empresa />);
    expect(screen.getByTestId('ai-spend-total')).toHaveTextContent('13,00 $');
    expect(screen.getByText('aprox.')).toBeOnTheScreen();
    const names = ['Redes', 'Finanzas', 'Sin agente'].map((n) => screen.getByText(n));
    expect(names).toHaveLength(3);
    expect(screen.getByText('10,00 $')).toBeOnTheScreen();
    expect(screen.getByText('0,50 $')).toBeOnTheScreen();
  });

  it('says when nothing was spent yet this month', async () => {
    await render(<Empresa />);
    expect(screen.getByText('Aún no hay gasto este mes.')).toBeOnTheScreen();
  });

  it('says a subscription has no cost per use, and shows its week used', async () => {
    mockConnections = [
      conn({ id: 'sub', kind: 'ai', provider: 'claude', method: 'subscription', position: 1, limits: { sevenDay: { utilization: 0.62, resetsAt: '2999-01-01T00:00:00Z', status: 'allowed' } } }),
    ];
    mockUsage.rows = [day({ connectionId: 'sub', costUsd: null })];
    await render(<Empresa />);
    expect(screen.getByText('Este mes todo ha ido con suscripción, sin coste por uso.')).toBeOnTheScreen();
    expect(screen.getByTestId('ai-spend-week-sub')).toHaveTextContent(/62 %/);
  });

  it('says it could not be read, next to the card, and a tap tries again', async () => {
    mockUsage.error = true;
    await render(<Empresa />);
    expect(screen.getByText('No hemos podido leer el gasto de este mes.')).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId('ai-spend'));
    expect(mockUsage.reload).toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('opens Conexiones on a tap', async () => {
    await render(<Empresa />);
    fireEvent.press(screen.getByTestId('ai-spend'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones');
  });
});

describe('Herramientas, IA and Claves', () => {
  it('shows the connected tools, a failing one marked, and no AI account among them', async () => {
    mockConnections = [conn({ id: 'g' }), conn({ id: 's', provider: 'stripe', status: 'failing' }), conn({ id: 'k', kind: 'ai', provider: 'anthropic', method: 'api_key', position: 1 })];
    await render(<Empresa />);
    expect(screen.getByText('Google')).toBeOnTheScreen();
    expect(screen.getByText('Stripe · falla')).toBeOnTheScreen();
    expect(screen.getByText('Claude con tu clave')).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId('open-tools'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones');
  });

  it('lists the AI accounts in their order, each opening its page', async () => {
    mockConnections = [
      conn({ id: 'a', kind: 'ai', provider: 'claude', method: 'subscription', position: 1 }),
      conn({ id: 'b', kind: 'ai', provider: 'anthropic', method: 'api_key', position: 2 }),
    ];
    await render(<Empresa />);
    fireEvent.press(screen.getByText('Claude con tu clave'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/ia/anthropic?id=b');
  });

  it('lists the keys, the first five, and the rest in Conexiones', async () => {
    const key = (n: number): OrgSecret => ({
      id: `s${n}`,
      orgId: 'c1',
      name: `key-${n}`,
      label: `Clave ${n}`,
      maker: null,
      storedByName: 'Ana',
      storedAt: '',
      lastUsedAt: null, forAgents: true,
      status: 'ok',
      pendingByName: null,
      pendingAt: null,
    } as OrgSecret);
    mockSecrets = [1, 2, 3, 4, 5, 6].map(key);
    await render(<Empresa />);
    expect(screen.getByText('Clave 5')).toBeOnTheScreen();
    expect(screen.queryByText('Clave 6')).toBeNull();
    fireEvent.press(screen.getByTestId('open-keys'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones');
  });

  it('has no Claves section without keys', async () => {
    await render(<Empresa />);
    expect(screen.queryByText('Claves')).toBeNull();
  });
});
