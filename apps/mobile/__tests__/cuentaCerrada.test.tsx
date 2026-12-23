import { fireEvent, render, screen } from '@testing-library/react-native';
import CuentaCerrada from '@/app/(app)/cuenta-cerrada';

// An account being deleted: its day, the way back, and the spaces that don't come back with it.

const order: string[] = [];
const mockReopen = jest.fn();
const mockEnter = jest.fn(async () => void order.push('spaces'));
const mockBack = jest.fn(() => void order.push('back'));
const mockSignOut = jest.fn();
let mockDay = '2999-01-22T10:00:00Z';

jest.mock('@/components/ghost/GhostViewer', () => ({ GhostViewer: () => null }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ enter: mockEnter }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ signOut: mockSignOut }) }));
jest.mock('@/lib/accountClosing', () => ({
  ...jest.requireActual('@/lib/accountClosing'),
  useAccountClosing: () => ({ day: mockDay, known: true }),
  reopenAccount: () => mockReopen(),
  accountIsBack: () => mockBack(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  order.length = 0;
  mockDay = '2999-01-22T10:00:00Z';
});

it('brings it back, its spaces read before the way in goes on', async () => {
  mockReopen.mockResolvedValue([]);
  await render(<CuentaCerrada />);
  expect(screen.getByText('Tu cuenta se borra el 22 de enero de 2999')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('account-keep'));
  expect(order).toEqual(['spaces', 'back']);
});

it('tells the spaces that don’t come back before going on', async () => {
  mockReopen.mockResolvedValue(['Taller', null]);
  await render(<CuentaCerrada />);
  await fireEvent.press(screen.getByTestId('account-keep'));
  expect(await screen.findByText('«Taller» y algún otro espacio ya se estaban borrando y no vuelven.')).toBeTruthy();
  expect(order).toEqual([]);
  await fireEvent.press(screen.getByTestId('account-go-on'));
  expect(order).toEqual(['spaces', 'back']);
});

it('says so when it is too late, and lets them out', async () => {
  mockDay = '2020-01-01T10:00:00Z';
  mockReopen.mockRejectedValue({ message: 'it is being deleted already', code: '55000' });
  await render(<CuentaCerrada />);
  expect(screen.getByText('Tu cuenta se está borrando')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('account-keep'));
  expect(await screen.findByText('Ya se está borrando: no se puede recuperar.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Salir'));
  expect(mockSignOut).toHaveBeenCalled();
});
