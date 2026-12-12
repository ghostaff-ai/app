import { fireEvent, render, screen } from '@testing-library/react-native';
import { SpacesSheet } from '@/components/SpacesSheet';

// A hold on the space's tab opens «Tus espacios» where you are (hold-space-tab.md).

const mockPush = jest.fn();
const mockChoose = jest.fn();
type Space = { id: string; slug: string; name: string; kind: 'personal' | 'company'; role: 'owner' | 'member'; displayName: string };
const ordago: Space = { id: 'c1', slug: 'ordago', name: 'Órdago', kind: 'company', role: 'owner', displayName: 'Jaime' };
const cultuvilla: Space = { id: 'c2', slug: 'cultuvilla', name: 'Cultuvilla', kind: 'company', role: 'owner', displayName: 'Jaime' };

jest.mock('expo-router', () => ({ router: { push: (p: string) => mockPush(p), back: jest.fn(), replace: jest.fn(), canGoBack: () => true } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({
  useActiveOrg: () => ({ organizations: [ordago, cultuvilla], active: ordago, choose: mockChoose, enter: jest.fn() }),
}));
jest.mock('@/lib/hooks/useDecisions', () => ({ useWaitingCounts: () => ({}) }));

beforeEach(() => jest.clearAllMocks());

describe('SpacesSheet', () => {
  it('switches to the space picked and closes, without going anywhere', async () => {
    const onClose = jest.fn();
    await render(<SpacesSheet open onClose={onClose} />);
    expect(screen.getByRole('header', { name: 'Tus espacios' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('space-c2'));
    expect(mockChoose).toHaveBeenCalledWith('c2');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('closes on its backdrop and its close button', async () => {
    const onClose = jest.fn();
    await render(<SpacesSheet open onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('spaces-sheet-backdrop'));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cerrar' }).at(-1)!);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(mockChoose).not.toHaveBeenCalled();
  });

  it('closes before opening a screen of its own', async () => {
    const onClose = jest.fn();
    await render(<SpacesSheet open onClose={onClose} />);
    await fireEvent.press(screen.getByText('Crear una empresa'));
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith('/crear-empresa');
  });

  it('shows nothing while closed', async () => {
    await render(<SpacesSheet open={false} onClose={jest.fn()} />);
    expect(screen.queryByText('Tus espacios')).toBeNull();
  });
});
