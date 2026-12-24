import type { AiUsageDay, Connection, OrgSecret } from '@ghostaff/shared';
import { madridMonth } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import Empresa from '@/app/(app)/(tabs)/empresa';

type Space = { id: string; slug: string; name: string; kind: 'personal' | 'company'; role: 'owner' | 'member'; displayName: string };
let mockActive: Space;

jest.mock('@/lib/tabs', () => ({ useTabScreenTop: () => 0, useTabBarSpace: () => 0 }));
const mockPush = jest.fn();
// The section on view is the page's `?seccion=`: a store that renders again when a tab sets it.
const mockParams = { seccion: undefined as string | undefined, listeners: new Set<() => void>() };
jest.mock('expo-router', () => {
  const { useSyncExternalStore } = jest.requireActual('react');
  const subscribe = (l: () => void) => {
    mockParams.listeners.add(l);
    return () => mockParams.listeners.delete(l);
  };
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      setParams: (p: { seccion: string }) => {
        mockParams.seccion = p.seccion;
        mockParams.listeners.forEach((l) => l());
      },
    },
    Link: jest.requireActual('../test/routerLink').Link,
    useFocusEffect: jest.fn(),
    useLocalSearchParams: () => ({ seccion: useSyncExternalStore(subscribe, () => mockParams.seccion) }),
  };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: mockActive, organizations: [mockActive] }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: null, signOut: jest.fn() }) }));
jest.mock('@/lib/hooks/useChat', () => ({ useMembers: () => ({ members: [], reload: jest.fn() }) }));
let mockAgentSecrets: Record<string, string>;
jest.mock('@/lib/hooks/useAgents', () => ({
  useAgents: () => ({ items: [{ id: 'f', name: 'Finanzas', secrets: mockAgentSecrets }, { id: 'r', name: 'Redes', secrets: {} }], loading: false, error: null, reload: jest.fn() }),
}));
let mockConnections: Connection[];
let mockUsage: { rows: AiUsageDay[]; month: string; loaded: boolean; error: boolean; reload: jest.Mock };
let mockSecrets: OrgSecret[];
jest.mock('@/lib/hooks/useConnections', () => ({
  useConnections: () => ({ items: mockConnections, loaded: true, error: null, reload: jest.fn() }),
  useSpendUsage: () => mockUsage,
  useAiUsage: () => ({ rows: [], reload: jest.fn() }),
  useAiPick: () => ({ pick: null, choose: jest.fn() }),
  useEngine: () => null,
  useClaudeLimits: () => mockReading,
}));
let mockReading: ReadonlySet<string> = new Set();
jest.mock('@/lib/hooks/useOrgSecrets', () => ({ useOrgSecrets: () => ({ items: mockSecrets, loaded: true, error: null, reload: jest.fn() }) }));
jest.mock('@/lib/hooks/useExternalParties', () => ({ useExternalParties: () => ({ items: [], loaded: true }) }));
jest.mock('@/components/SpacesMenu', () => ({ SpaceButton: () => null }));
jest.mock('@/components/chat/Avatar', () => ({ Avatar: () => null }));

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
  model: null,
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
  mockAgentSecrets = {};
  mockUsage = { rows: [], month: madridMonth(), loaded: true, error: false, reload: jest.fn() };
  mockPush.mockClear();
  mockParams.seccion = undefined;
});

const open = (section: string) => fireEvent.press(screen.getByTestId(`section-${section}`));

describe('Empresa', () => {
  it('offers to invite into a company you own', async () => {
    mockActive = { id: 'c1', slug: 'ordago', name: 'Órdago', kind: 'company', role: 'owner', displayName: 'Jaime' };
    await render(<Empresa />);
    await open('people');
    expect(screen.getByRole('link', { name: /Invitar a alguien/ })).toBeOnTheScreen();
  });

  it('does not offer it in your personal space, where nobody can be invited', async () => {
    mockActive = { id: 'p1', slug: 'personal', name: 'Personal', kind: 'personal', role: 'owner', displayName: 'Jaime' };
    await render(<Empresa />);
    await open('people');
    expect(screen.queryByRole('button', { name: /Invitar a alguien/ })).toBeNull();
  });

  it('shows one section at a time, Cerebro first, then IA, Herramientas and Personas', async () => {
    await render(<Empresa />);
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Cerebro', 'IA', 'Herramientas', 'Personas']);
    for (const id of ['open-memory', 'files', 'open-externals', 'edit-org']) expect(screen.getByTestId(id)).toBeOnTheScreen();
    expect(screen.getByText('Registro')).toBeOnTheScreen();
    expect(screen.queryByTestId('open-tools')).toBeNull();
    await open('tools');
    expect(screen.getByTestId('open-tools')).toBeOnTheScreen();
    expect(screen.queryByTestId('open-memory')).toBeNull();
  });

  it('marks a section with something failing, since it may not be the one on view', async () => {
    mockConnections = [conn({ id: 'b', kind: 'ai', provider: 'anthropic', method: 'api_key', status: 'failing' })];
    await render(<Empresa />);
    expect(screen.getByRole('tab', { name: 'IA, algo falla' })).toBeOnTheScreen();
    expect(screen.queryByTestId('section-failing-tools')).toBeNull();
  });
});

describe('where the AI goes', () => {
  const sub = conn({ id: 'sub', kind: 'ai', provider: 'claude', method: 'subscription', position: 1, limits: { sevenDay: { utilization: 0.62, resetsAt: '2999-01-01T00:00:00Z', status: 'allowed' } } });
  const key = conn({ id: 'key', kind: 'ai', provider: 'anthropic', method: 'api_key', position: 2 });
  const million = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 };

  it('shares the month out among the agents, subscription and keys together', async () => {
    mockConnections = [sub, key];
    // Two dollars' worth on the subscription, two on the key.
    mockUsage.rows = [day({ connectionId: 'sub', model: 'claude-sonnet-5-5', tokens: million, costUsd: null }), day({ agentId: 'r', costUsd: 2 }), day({ day: '2020-01-01', costUsd: 99 })];
    await render(<Empresa />);
    expect(screen.getByTestId('share-row-f')).toHaveTextContent(/Finanzas50 %/);
    expect(screen.getByTestId('share-row-r')).toHaveTextContent(/Redes50 %/);
  });

  it('a tap takes an agent out and shares the rest again, and another puts it back', async () => {
    mockUsage.rows = [day({ costUsd: 6 }), day({ agentId: 'r', costUsd: 3 }), day({ agentId: null, costUsd: 1 })];
    await render(<Empresa />);
    expect(screen.getByTestId('share-middle')).toHaveTextContent('60 %');
    await fireEvent.press(screen.getByTestId('share-f'));
    expect(screen.getByTestId('share-row-r')).toHaveTextContent(/75 %/);
    expect(screen.queryByTestId('share-arc-f')).toBeNull();
    await fireEvent.press(screen.getByTestId('share-f'));
    expect(screen.getByTestId('share-middle')).toHaveTextContent('60 %');
  });

  it('keeps the last one in', async () => {
    mockUsage.rows = [day({})];
    await render(<Empresa />);
    await fireEvent.press(screen.getByTestId('share-f'));
    expect(screen.getByTestId('share-middle')).toHaveTextContent('100 %');
  });

  it('shows each account with its week or its cost', async () => {
    mockConnections = [sub, key];
    mockUsage.rows = [day({ connectionId: 'sub', model: 'claude-sonnet-5-5', tokens: million, costUsd: null }), day({ costUsd: 2 })];
    await render(<Empresa />);
    await fireEvent.press(screen.getByTestId('ai-spend-accounts'));
    expect(screen.getByTestId('share-row-sub')).toHaveTextContent(/62 % de la semana50 %/);
    expect(screen.getByTestId('share-row-key')).toHaveTextContent(/2,00 \$ este mes50 %/);
  });

  it('opens a part into what is inside, and goes back keeping what was taken out', async () => {
    mockConnections = [sub, key];
    mockUsage.rows = [
      day({ costUsd: 3, model: 'claude-opus-5-5' }),
      day({ connectionId: 'sub', model: 'claude-sonnet-5-5', tokens: { ...million, input: 500_000 }, costUsd: null }),
      day({ agentId: 'r', costUsd: 4 }),
      day({ agentId: null, costUsd: 2 }),
    ];
    await render(<Empresa />);
    expect(screen.queryByTestId('share-close-0')).toBeNull();
    await fireEvent.press(screen.getByTestId('share-none'));
    await fireEvent.press(screen.getByTestId('share-arc-f'));
    // Finanzas stays on top with its part of the whole, and the others go.
    expect(screen.getByTestId('share-close-0')).toHaveTextContent('Finanzas50 %');
    expect(screen.queryByTestId('share-row-r')).toBeNull();
    // Inside: three quarters on the key, a quarter on the subscription, whose week isn't Finanzas' own.
    expect(screen.getByTestId('share-row-key')).toHaveTextContent(/3,00 \$ este mes75 %/);
    expect(screen.getByTestId('share-row-sub')).toHaveTextContent(/Suscripción25 %/);
    await fireEvent.press(screen.getByTestId('share-open-key'));
    expect(screen.getByTestId('share-close-0')).toHaveTextContent('Finanzas50 %');
    expect(screen.getByTestId('share-close-1')).toHaveTextContent(/75 %$/);
    expect(screen.getByTestId('share-row-claude-opus-5-5')).toHaveTextContent('Claude Opus 5.5100 %');
    // A model has nothing inside: it only goes to the middle.
    await fireEvent.press(screen.getByTestId('share-open-claude-opus-5-5'));
    expect(screen.queryByTestId('share-close-2')).toBeNull();
    expect(screen.getByTestId('share-middle')).toHaveTextContent('100 %');
    // One tap on Finanzas closes all of it.
    await fireEvent.press(screen.getByTestId('share-close-0'));
    expect(screen.queryByTestId('share-close-0')).toBeNull();
    expect(screen.getByTestId('share-row-r')).toHaveTextContent(/50 %/);
    expect(screen.queryByTestId('share-arc-none')).toBeNull();
  });

  it('starts from the outside again when you change between agents and accounts', async () => {
    mockConnections = [key];
    mockUsage.rows = [day({})];
    await render(<Empresa />);
    await fireEvent.press(screen.getByTestId('share-open-f'));
    await fireEvent.press(screen.getByTestId('ai-spend-accounts'));
    expect(screen.queryByTestId('share-close-0')).toBeNull();
    await fireEvent.press(screen.getByTestId('share-open-key'));
    expect(screen.getByTestId('share-row-f')).toHaveTextContent(/Finanzas100 %/);
  });

  it('shows another month, or all of them added up, from the period button', async () => {
    mockUsage.rows = [day({ day: '2026-12-02', costUsd: 3 }), day({ day: '2026-11-20', agentId: 'r', costUsd: 1 })];
    mockUsage.month = '2026-12';
    await render(<Empresa />);
    expect(screen.getByTestId('ai-spend-period')).toHaveTextContent('Diciembre');
    expect(screen.getByTestId('share-row-f')).toHaveTextContent(/Finanzas100 %/);
    await fireEvent.press(screen.getByTestId('ai-spend-period'));
    await fireEvent.press(screen.getByTestId('ai-spend-period-2026-11'));
    expect(screen.getByTestId('ai-spend-period')).toHaveTextContent('Noviembre');
    expect(screen.getByTestId('share-row-r')).toHaveTextContent(/Redes100 %/);
    await fireEvent.press(screen.getByTestId('ai-spend-period'));
    await fireEvent.press(screen.getByTestId('ai-spend-period-all'));
    expect(screen.getByTestId('ai-spend-period')).toHaveTextContent('Todo');
    expect(screen.getByTestId('share-row-f')).toHaveTextContent(/Finanzas75 %/);
    expect(screen.getByTestId('share-row-r')).toHaveTextContent(/Redes25 %/);
  });

  it('says when nothing was spent yet this month', async () => {
    await render(<Empresa />);
    expect(screen.getByText('Aún no hay gasto este mes.')).toBeOnTheScreen();
  });

  it('says how much it leaves out for want of a price', async () => {
    mockUsage.rows = [day({}), day({ model: 'unheard-of', costUsd: null, uses: 3 })];
    await render(<Empresa />);
    expect(screen.getByText(/Sin contar 3 usos de modelos sin precio conocido/)).toBeOnTheScreen();
  });

  it('says it could not be read, and a tap tries again', async () => {
    mockUsage.error = true;
    await render(<Empresa />);
    await fireEvent.press(screen.getByTestId('ai-spend-retry'));
    expect(screen.getByText('No hemos podido leer el gasto.')).toBeOnTheScreen();
    expect(mockUsage.reload).toHaveBeenCalled();
  });
});

const secret = (p: Partial<OrgSecret>): OrgSecret =>
  ({
    id: 's',
    orgId: 'c1',
    name: 'key',
    label: 'Clave',
    maker: null,
    storedByName: 'Ana',
    storedAt: '',
    lastUsedAt: null,
    forAgents: true,
    status: 'ok',
    pendingByName: null,
    pendingAt: null,
    ...p,
  }) as OrgSecret;

describe('Herramientas and IA', () => {
  it('shows each connected account by itself, a failing one marked, and no AI account among them', async () => {
    mockConnections = [
      conn({ id: 'g', hint: 'ana@horno.es' }),
      conn({ id: 's', provider: 'stripe', status: 'failing' }),
      conn({ id: 'k', kind: 'ai', provider: 'anthropic', method: 'api_key', position: 1 }),
    ];
    await render(<Empresa />);
    expect(screen.getByRole('tab', { name: 'Herramientas, algo falla' })).toBeOnTheScreen();
    await open('tools');
    expect(screen.getByTestId('tool-g')).toHaveTextContent(/ana@horno\.esGoogle/);
    expect(screen.getByTestId('tool-s')).toHaveTextContent(/Falla/);
    await fireEvent.press(screen.getByTestId('tool-s'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/stripe');
    await open('ai');
    expect(screen.getByText('Claude con tu clave')).toBeOnTheScreen();
  });

  it('opens each mailbox on its own page, by its address', async () => {
    mockConnections = [
      conn({ id: 'm1', provider: 'correo', method: 'imap', hint: 'ana@gmail.com', settings: { provider: 'gmail' } }),
      conn({ id: 'm2', provider: 'correo', method: 'imap', hint: 'pedidos@horno.es', settings: { provider: 'other' } }),
    ];
    await render(<Empresa />);
    await open('tools');
    expect(screen.getByText('ana@gmail.com')).toBeOnTheScreen();
    expect(screen.getByText('Gmail')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('pedidos@horno.es'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/correo?id=m2');
  });

  it('puts a key among the tools by its service, the rest under Otras claves, and marks one missing', async () => {
    mockConnections = [conn({ id: 'g', hint: 'ana@horno.es' })];
    mockSecrets = [secret({ id: 's1', name: 'stripe-live', label: 'Pagos' }), secret({ id: 's2', name: 'erp', label: 'ERP de la tienda' })];
    await render(<Empresa />);
    expect(screen.queryByRole('tab', { name: 'Herramientas, algo falla' })).toBeNull();
    await open('tools');
    const order = screen.getAllByText(/^(ana@horno\.es|Pagos)$/).map((t) => t.props.children);
    expect(order).toEqual(['ana@horno.es', 'Pagos']);
    expect(screen.getByTestId('key-stripe-live')).toHaveTextContent(/Clave · Ningún agente la usa/);
    expect(screen.getByText('Otras claves')).toBeOnTheScreen();
    expect(screen.getByTestId('key-erp')).toHaveTextContent(/ERP de la tienda/);
    await fireEvent.press(screen.getByTestId('key-erp'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/clave?name=erp');
  });

  it('marks Herramientas when a key stopped working', async () => {
    mockSecrets = [secret({ name: 'meta-token', label: 'Token de Meta', status: 'missing' })];
    await render(<Empresa />);
    expect(screen.getByRole('tab', { name: 'Herramientas, algo falla' })).toBeOnTheScreen();
  });

  it('marks Herramientas when an agent needs a key nobody stored, and says it is missing', async () => {
    mockAgentSecrets = { META_TOKEN: 'meta-token' };
    await render(<Empresa />);
    expect(screen.getByRole('tab', { name: 'Herramientas, algo falla' })).toBeOnTheScreen();
    await open('tools');
    expect(screen.getByTestId('key-meta-token')).toHaveTextContent(/Falta/);
  });

  it('leaves no mark for a key agents cannot use yet, which nobody can fix', async () => {
    mockAgentSecrets = { ERP_TOKEN: 'erp' };
    await render(<Empresa />);
    expect(screen.queryByRole('tab', { name: 'Herramientas, algo falla' })).toBeNull();
    await open('tools');
    expect(screen.getByTestId('key-erp')).toHaveTextContent(/Aún no se usa/);
  });

  it('leaves no mark for a key waiting for an owner to approve it', async () => {
    mockSecrets = [secret({ name: 'erp', label: 'ERP', status: 'missing', pendingAt: '2026-12-17T10:00:00Z', pendingByName: 'Ana' })];
    await render(<Empresa />);
    expect(screen.queryByRole('tab', { name: 'Herramientas, algo falla' })).toBeNull();
  });

  it('puts an account before a key of the same service, and gives two mailboxes their own rows', async () => {
    mockConnections = [
      conn({ id: 's', provider: 'stripe', hint: 'pagos@horno.es' }),
      conn({ id: 'm1', provider: 'correo', method: 'imap', hint: 'a@horno.es', settings: { provider: 'other' } }),
      conn({ id: 'm2', provider: 'correo', method: 'imap', hint: 'b@horno.es', settings: { provider: 'other' } }),
    ];
    mockSecrets = [secret({ name: 'stripe-live', label: 'Pagos' })];
    await render(<Empresa />);
    await open('tools');
    expect(screen.getByTestId('tool-m1')).toHaveTextContent(/a@horno\.es/);
    expect(screen.getByTestId('tool-m2')).toHaveTextContent(/b@horno\.es/);
    const order = screen.getAllByText(/^(pagos@horno\.es|Pagos)$/).map((t) => t.props.children);
    expect(order).toEqual(['pagos@horno.es', 'Pagos']);
  });

  it('lists the AI accounts in their order, each opening its page', async () => {
    mockConnections = [
      conn({ id: 'a', kind: 'ai', provider: 'claude', method: 'subscription', position: 1 }),
      conn({ id: 'b', kind: 'ai', provider: 'anthropic', method: 'api_key', position: 2 }),
    ];
    await render(<Empresa />);
    await open('ai');
    fireEvent.press(screen.getByText('Claude con tu clave'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/ia/anthropic?id=b');
  });

  it('shows under each AI account its week as a bar, or what a key cost this month', async () => {
    mockConnections = [
      conn({ id: 'a', kind: 'ai', provider: 'claude', method: 'subscription', position: 1, limits: { sevenDay: { utilization: 0.62, resetsAt: '2999-01-01T00:00:00Z', status: 'allowed' } } }),
      conn({ id: 'n', kind: 'ai', provider: 'claude', method: 'subscription', position: 2 }),
      conn({ id: 'b', kind: 'ai', provider: 'anthropic', method: 'api_key', position: 3 }),
    ];
    mockUsage.rows = [day({ connectionId: 'b', costUsd: 2.5 }), day({ connectionId: 'b', day: '2020-01-01', costUsd: 99 })];
    await render(<Empresa />);
    await open('ai');
    expect(screen.getByTestId('ai-account-a')).toHaveTextContent(/62 % de la semana · Se renueva/);
    expect(screen.getByTestId('ai-week-a')).toBeOnTheScreen();
    expect(screen.getByTestId('ai-account-n')).toHaveTextContent(/aún sin datos de su semana/);
    expect(screen.queryByTestId('ai-week-n')).toBeNull();
    expect(screen.getByTestId('ai-account-b')).toHaveTextContent(/2,50 \$ este mes/);
    expect(screen.queryByTestId('ai-week-b')).toBeNull();
  });

  it('says a subscription whose week nobody knows is being asked', async () => {
    mockConnections = [conn({ id: 'n', kind: 'ai', provider: 'claude', method: 'subscription', position: 1 })];
    mockReading = new Set(['n']);
    await render(<Empresa />);
    await open('ai');
    expect(screen.getByTestId('ai-account-n')).toHaveTextContent(/consultando su semana/);
    mockReading = new Set();
  });

  it('adds a tool or a key from one place', async () => {
    await render(<Empresa />);
    await open('tools');
    expect(screen.getByText('Aún no hay ninguna conectada')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('open-tools'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/anadir');
  });
});
