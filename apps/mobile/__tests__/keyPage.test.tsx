import type { OrgSecret } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
import KeyPage from '@/components/connections/KeyPage';

// A key's page (secrets-from-the-app.md): whether agents can use it yet (keys-stay-out-of-runs.md, slice 4).

let mockKey: OrgSecret;
jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link,
  Stack: { Screen: () => null },
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({ name: mockKey.name }),
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: 'owner' } }) }));
jest.mock('@/lib/hooks/useOrgSecrets', () => ({ useOrgSecrets: () => ({ items: [mockKey], loaded: true, error: null, reload: jest.fn() }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [], loading: false }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));

const key = (o: Partial<OrgSecret>) =>
  ({ id: 'k', orgId: 'o1', name: 'banco', label: 'Banco', maker: null, storedByName: 'Ana', storedAt: '2026-12-01T10:00:00Z', lastUsedAt: null, status: 'ok', pendingByName: null, pendingAt: null, ...o }) as OrgSecret;
const NOT_YET = /tus agentes aún no pueden usarla/;

it('says agents cannot use it yet, and not that a run missed it', async () => {
  mockKey = key({ status: 'missing' });
  await render(<KeyPage />);
  expect(screen.getByText(NOT_YET)).toBeOnTheScreen();
  expect(screen.queryByText(/no la encontró/)).toBeNull();
});

it('says nothing of it on a key they can use', async () => {
  mockKey = key({ name: 'meta-token', label: 'Token de Meta' });
  await render(<KeyPage />);
  expect(screen.queryByText(NOT_YET)).toBeNull();
});
