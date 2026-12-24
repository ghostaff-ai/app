import { fireEvent, render, screen } from '@testing-library/react-native';
import { SpaceButton, SpacesMenu } from '@/components/SpacesMenu';

// The space's logo, and a hold on the space's tab, open the same menu (empresa-sections.md, decision 3).

const mockPush = jest.fn();
const mockChoose = jest.fn();
type Space = { id: string; slug: string; name: string; kind: 'personal' | 'company'; role: 'owner' | 'member'; displayName: string; logoPath: null };
const mockOrdago: Space = { id: 'c1', slug: 'ordago', name: 'Órdago', kind: 'company', role: 'owner', displayName: 'Jaime', logoPath: null };
const mockCultuvilla: Space = { ...mockOrdago, id: 'c2', slug: 'cultuvilla', name: 'Cultuvilla' };

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({}));
jest.mock('@/lib/avatars', () => ({ usePhoto: (path: string | null) => ({ url: path ? `https://photos/${path}` : null, failed: () => {} }), useAvatars: () => ({ pathOf: () => null }) }));
let mockProfile: { fullName: string | null; avatarPath: string | null } | null = null;
jest.mock('@/lib/profile/ProfileContext', () => ({ useProfile: () => ({ profile: mockProfile }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { email: 'jaime@example.com' } } }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({
  useActiveOrg: () => ({ organizations: [mockOrdago, mockCultuvilla], active: mockOrdago, choose: mockChoose, enter: jest.fn() }),
}));
jest.mock('@/lib/hooks/useDecisions', () => ({ useWaitingCounts: () => ({}) }));

beforeEach(() => {
  jest.clearAllMocks();
  mockProfile = null;
});

it('the logo opens it, and picking a space switches and closes without going anywhere', async () => {
  await render(<SpaceButton />);
  expect(screen.queryByTestId('spaces-menu')).toBeNull();
  await fireEvent.press(screen.getByTestId('space-button'));
  await fireEvent.press(screen.getByTestId('space-c2'));
  expect(mockChoose).toHaveBeenCalledWith('c2');
  expect(mockPush).not.toHaveBeenCalled();
  expect(screen.queryByTestId('spaces-menu')).toBeNull();
});

it('closes on its backdrop', async () => {
  const onClose = jest.fn();
  await render(<SpacesMenu open onClose={onClose} />);
  await fireEvent.press(screen.getByTestId('spaces-menu-backdrop'));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('holds «Tu cuenta», over Empresa so there is a way back, and leaves signing out to it', async () => {
  const onClose = jest.fn();
  await render(<SpacesMenu open onClose={onClose} />);
  await fireEvent.press(screen.getByTestId('open-account'));
  expect(onClose).toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledWith('/empresa/cuenta', { withAnchor: true });
  expect(screen.queryByText('Cerrar sesión')).toBeNull();
});

it('closes before opening a screen of its own', async () => {
  const onClose = jest.fn();
  await render(<SpacesMenu open onClose={onClose} />);
  await fireEvent.press(screen.getByText('Crear una empresa'));
  expect(onClose).toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledWith('/crear-empresa');
});

it('shows your own photo on «Tu cuenta» when you have one, and none when you do not', async () => {
  const shown = () => JSON.stringify(screen.toJSON()).includes('https://photos/me.jpg');
  await render(<SpacesMenu open onClose={jest.fn()} />);
  expect(shown()).toBe(false);
  mockProfile = { fullName: 'Jaime', avatarPath: 'me.jpg' };
  await screen.rerender(<SpacesMenu open onClose={jest.fn()} />);
  expect(shown()).toBe(true);
});
