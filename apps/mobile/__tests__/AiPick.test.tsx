import type { Connection } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Connections from '@/app/(app)/(tabs)/empresa/conexiones';

// Conexiones › «Qué cuenta usan primero» (multiple-ai-accounts.md, decision 2): with two Claude
// subscriptions or more, an owner chooses between the list's order and the one with the most use left;
// the choice is read and saved through the services, as the signed-in owner.

let mockRole: 'owner' | 'member';
let mockItems: Connection[];
const mockGetPick = jest.fn();
const mockSetPick = jest.fn();

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: null }) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  Link: ({ children }: { children: unknown }) => children,
  Stack: { Screen: () => null },
  usePathname: () => '/empresa/conexiones',
  useGlobalSearchParams: () => ({}),
  useFocusEffect: (effect: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => effect(), [effect]);
  },
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({
  ...jest.requireActual('@/lib/hooks/useConnections'),
  useConnections: () => ({ items: mockItems, reload: jest.fn() }),
  useAiUsage: () => ({ rows: [], reload: jest.fn() }),
  useEngine: () => null,
}));
jest.mock('@/lib/hooks/useOrgSecrets', () => ({ useOrgSecrets: () => ({ items: [], loaded: true, reload: jest.fn() }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [], loading: false }) }));
jest.mock('@/lib/hooks/usePendingGuides', () => ({ usePendingGuides: () => ({ items: [], failed: false, reload: jest.fn(), decide: jest.fn() }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    { getAiPick: (...a: unknown[]) => mockGetPick(...a), setAiPick: (...a: unknown[]) => mockSetPick(...a), setAiOrder: jest.fn() },
    { real: 'all' },
  ),
);

const ai = (id: string, provider: string, hint: string): Connection =>
  ({ id, orgId: 'o1', kind: 'ai', forAgents: true, provider, method: provider === 'claude' ? 'subscription' : 'api_key', hint, label: null, status: 'ok', position: 1, limits: {} }) as unknown as Connection;

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'owner';
  mockItems = [ai('s1', 'claude', 'ana@example.com'), ai('s2', 'claude', 'bea@example.com'), ai('k', 'anthropic', '1234')];
  mockGetPick.mockResolvedValue('order');
  mockSetPick.mockResolvedValue(undefined);
});

const choice = (pick: string) => screen.getByTestId(`ai-pick-${pick}`);

describe('which AI account the agents use first', () => {
  it('shows the list’s order chosen by default', async () => {
    await render(<Connections />);
    expect(await screen.findByText('Qué cuenta usan primero')).toBeOnTheScreen();
    expect(mockGetPick).toHaveBeenCalledWith({}, 'o1');
    expect(choice('order')).toBeChecked();
    expect(choice('most_left')).not.toBeChecked();
    expect(screen.getByText('Tus agentes usan la primera. Si falla o llega a su límite, siguen con la siguiente.')).toBeOnTheScreen();
  });

  it('an owner picks the one with the most use left, which is saved and says so under the list', async () => {
    await render(<Connections />);
    await screen.findByText('Qué cuenta usan primero');
    await act(async () => {
      await fireEvent.press(choice('most_left'));
    });
    expect(mockSetPick).toHaveBeenCalledWith({}, 'o1', 'most_left');
    expect(choice('most_left')).toBeChecked();
    expect(screen.getByText(/usan primero la suscripción de Claude con más uso por gastar/)).toBeOnTheScreen();
  });

  it('says under the list that a key put first goes before the subscriptions', async () => {
    mockGetPick.mockResolvedValue('most_left');
    await render(<Connections />);
    expect(await screen.findByText(/van después, salvo que pongas una la primera/)).toBeOnTheScreen();
  });

  it('says so when it could not be saved, and keeps what there was', async () => {
    mockSetPick.mockRejectedValue(new Error('42501'));
    await render(<Connections />);
    await screen.findByText('Qué cuenta usan primero');
    await act(async () => {
      await fireEvent.press(choice('most_left'));
    });
    expect(screen.getByText('No hemos podido guardarlo. Inténtalo de nuevo.')).toBeOnTheScreen();
    expect(choice('order')).toBeChecked();
  });

  it('stays with a single subscription while it is chosen, so it can be undone', async () => {
    mockItems = [ai('k', 'anthropic', '1234'), ai('s1', 'claude', 'ana@example.com')];
    mockGetPick.mockResolvedValue('most_left');
    await render(<Connections />);
    expect(await screen.findByText('Qué cuenta usan primero')).toBeOnTheScreen();
    expect(choice('most_left')).toBeChecked();
    expect(screen.getByText(/Las claves de API y Google Cloud van después/)).toBeOnTheScreen();
  });

  it('is not there with a single subscription, nor for a member', async () => {
    mockItems = [ai('s1', 'claude', 'ana@example.com'), ai('k', 'anthropic', '1234')];
    const { unmount } = await render(<Connections />);
    await act(async () => {});
    expect(screen.queryByText('Qué cuenta usan primero')).toBeNull();
    unmount();
    mockRole = 'member';
    mockItems = [ai('s1', 'claude', 'ana@example.com'), ai('s2', 'claude', 'bea@example.com')];
    await render(<Connections />);
    await act(async () => {});
    expect(screen.queryByText('Qué cuenta usan primero')).toBeNull();
  });
});
