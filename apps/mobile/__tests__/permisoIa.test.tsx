import type { Connection } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import PermisoIa from '@/app/(app)/(tabs)/empresa/permiso-ia';

// «Tus datos y la IA» in «Tu cuenta»: what they agreed to, what stops and what doesn't, and taking it back
// (docs/plans/ongoing/public-release.md, «Taking it back»).

const space = (id: string, name: string, kind = 'company') => ({ id, slug: id, name, kind, role: 'owner', displayName: 'Ana' });
let mockSpaces: { alone: object[]; onlyOwner: object[]; shared: object[] };
const mockAccountSpaces = jest.fn();
const mockTakeBack = jest.fn();

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', name: 'Panadería' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useConnections: () => ({ items: [{ kind: 'ai', provider: 'claude', forAgents: true } as Connection], loaded: true }) }));
jest.mock('@/lib/aiConsent', () => ({ ...jest.requireActual('@/lib/aiConsent'), takeBack: (...a: unknown[]) => mockTakeBack(...a) }));
jest.mock('@/components/SpaceAvatar', () => ({ SpaceAvatar: () => null }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ listMyOrganizations: async () => [{ id: 'now' }], accountSpaces: async (...a: unknown[]) => mockAccountSpaces(...a.slice(1)) }),
);

beforeEach(() => {
  mockSpaces = { alone: [space('p', 'Personal', 'personal')], onlyOwner: [space('t', 'Taller')], shared: [space('o', 'Panadería')] };
  mockAccountSpaces.mockReset().mockImplementation(async () => mockSpaces);
  mockTakeBack.mockReset().mockResolvedValue(undefined);
});

it('says what was agreed to, which spaces stop and which go on, by who is in them now', async () => {
  await render(<PermisoIa />);
  expect(await screen.findByText('Anthropic (Claude), en Estados Unidos')).toBeTruthy();
  expect(mockAccountSpaces).toHaveBeenCalledWith('ana', [{ id: 'now' }]);
  expect(screen.getByTestId('stops-p')).toHaveTextContent(/Personal.*Solo estás tú: sus agentes dejan de trabajar/);
  expect(screen.getByTestId('goes-on')).toHaveTextContent(/Panadería y Taller.*sus agentes siguen trabajando/);
  expect(mockTakeBack).not.toHaveBeenCalled();
});

it('names no space that goes on when they are alone in all of theirs', async () => {
  mockSpaces = { ...mockSpaces, onlyOwner: [], shared: [] };
  await render(<PermisoIa />);
  expect(await screen.findByTestId('stops-p')).toBeTruthy();
  expect(screen.queryByTestId('goes-on')).toBeNull();
});

it('takes it back with one press', async () => {
  await render(<PermisoIa />);
  await fireEvent.press(await screen.findByTestId('ai-consent-withdraw'));
  expect(mockTakeBack).toHaveBeenCalledWith('ana');
});

it('says why when it couldn’t, and lets them try again', async () => {
  mockTakeBack.mockRejectedValueOnce(new Error('Network request failed'));
  await render(<PermisoIa />);
  await fireEvent.press(await screen.findByTestId('ai-consent-withdraw'));
  expect(await screen.findByText('Sin conexión. Revisa tu red y vuelve a intentarlo.')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('ai-consent-withdraw'));
  expect(mockTakeBack).toHaveBeenCalledTimes(2);
});

it('offers no button before it can say what happens', async () => {
  mockAccountSpaces.mockRejectedValueOnce(new Error('Network request failed'));
  await render(<PermisoIa />);
  expect(await screen.findByText('No hemos podido cargarlo')).toBeTruthy();
  expect(screen.queryByTestId('ai-consent-withdraw')).toBeNull();
  await fireEvent.press(screen.getByText('Reintentar'));
  expect(await screen.findByTestId('ai-consent-withdraw')).toBeTruthy();
});
