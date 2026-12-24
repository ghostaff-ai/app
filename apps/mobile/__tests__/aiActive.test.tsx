import type { Connection } from '@ghostaff/shared';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AiConnectionPage from '@/components/connections/AiConnectionPage';

// One AI account's page: an owner activates and deactivates it, and adding one says it starts deactivated
// when another is active.

const mockSet = jest.fn(async (..._a: unknown[]) => {});
const mockReload = jest.fn(async () => {});
const mockState = { params: {} as Record<string, string>, items: [] as Connection[] };

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: {}, Stack: { Screen: () => null }, useLocalSearchParams: () => mockState.params }));
jest.mock('expo-web-browser', () => ({}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ success: jest.fn() }));
jest.mock('@/lib/layout', () => ({ DESKTOP_PAGE: {}, useIsDesktop: () => false }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', name: 'Panadería', role: 'owner' } }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [], loading: false }) }));
jest.mock('@/lib/hooks/useConnections', () => ({
  useConnections: () => ({ items: mockState.items, loaded: true, error: null, reload: mockReload }),
  useAiUsage: () => ({ rows: [] }),
  useAiPick: () => ({ pick: 'order' }),
  useEngine: () => null,
  useClaudeLimits: () => new Set(),
}));
jest.mock('@ghostaff/shared/services', () => ({ setAiConnectionForAgents: (...a: unknown[]) => mockSet(...a) }));

const account = (id: string, provider: string, forAgents: boolean): Connection => ({
  id, orgId: 'o', kind: 'ai', provider, method: 'api_key', hint: '1234', settings: {}, status: 'ok', statusReason: null, checkedAt: '',
  connectedByName: 'Ana', updatedAt: '2026-12-16T10:00:00Z', position: 1, label: null, limits: {}, lastUsedAt: null, forAgents, agentId: null,
});

beforeEach(() => jest.clearAllMocks());

it('activates a deactivated account, which has no place in the order until then', async () => {
  mockState.params = { provider: 'openai', id: 'b' };
  mockState.items = [account('a', 'claude', true), account('b', 'openai', false)];
  const { getByTestId, queryByText } = await render(<AiConnectionPage />);
  expect(getByTestId('ai-for-agents').props.value).toBe(false);
  expect(queryByText('Lugar en el orden')).toBeNull();
  await fireEvent(getByTestId('ai-for-agents'), 'valueChange', true);
  await waitFor(() => expect(mockReload).toHaveBeenCalled());
  expect(mockSet).toHaveBeenCalledWith({}, 'b', true);
});

it('says a new account starts deactivated only when another is active', async () => {
  mockState.params = { provider: 'openai' };
  mockState.items = [account('a', 'claude', true)];
  const added = await render(<AiConnectionPage />);
  expect(added.queryByTestId('ai-starts-off')).toBeTruthy();
  await added.unmount();
  mockState.items = [];
  expect((await render(<AiConnectionPage />)).queryByTestId('ai-starts-off')).toBeNull();
});
