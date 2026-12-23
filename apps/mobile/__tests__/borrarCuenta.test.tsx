import { act, fireEvent, render, screen } from '@testing-library/react-native';
import BorrarCuenta from '@/app/(app)/(tabs)/empresa/borrar-cuenta';
import BeforeTheTabs from '@/app/(app)/borrar-cuenta';

// «Borrar mi cuenta»: what goes and what stays, proving it is you, then the red button; and the only owner of a
// space with others, who has to leave it to someone first.

const space = (id: string, name: string, kind = 'company') => ({ id, slug: id, name, kind, role: 'owner', displayName: 'Ana' });
const mockSpaces = { alone: [space('p', 'Personal', 'personal')], onlyOwner: [] as object[], shared: [space('o', 'Panadería')] };
const mockSendCode = jest.fn();
const mockVerifyCode = jest.fn();
const mockElsewhere = jest.fn();
const mockClose = jest.fn();
const mockEnter = jest.fn();
const mockChoose = jest.fn();
const mockNavigate = jest.fn();
let mockProviders: string[];

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => {
  const React = require('react');
  return { Link: jest.requireActual('../test/routerLink').Link, router: { navigate: (p: string) => mockNavigate(p), back: jest.fn() }, useFocusEffect: (f: () => void) => React.useEffect(f, [f]) };
});
const mockOrgs: object[] = [{ id: 't' }];
const mockNow = [{ id: 'made-elsewhere' }];
const mockAccountSpaces = jest.fn();
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ organizations: mockOrgs, choose: mockChoose, enter: mockEnter }) }));
const mockUser = { id: 'u1', email: 'ana@example.com', app_metadata: { providers: [] as string[] } };
jest.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ session: { user: { ...mockUser, app_metadata: { providers: mockProviders } } }, sendCode: mockSendCode, verifyCode: mockVerifyCode, signOutElsewhere: mockElsewhere }),
}));
jest.mock('@/lib/accountClosing', () => ({ ...jest.requireActual('@/lib/accountClosing'), closeAccount: (id: string) => mockClose(id) }));
jest.mock('@/components/SpaceAvatar', () => ({ SpaceAvatar: () => null }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ listMyOrganizations: async () => mockNow, accountSpaces: async (...a: unknown[]) => (mockAccountSpaces(...a.slice(1)), { ...mockSpaces }) }, { real: ['needsFreshSignIn'] }),
);

beforeEach(() => {
  jest.clearAllMocks();
  mockProviders = ['email'];
  mockSpaces.onlyOwner = [];
  for (const f of [mockSendCode, mockVerifyCode, mockElsewhere, mockEnter]) f.mockResolvedValue(undefined);
  mockClose.mockResolvedValue('2027-01-22T10:00:00Z');
});

const open = async () => {
  await render(<BorrarCuenta />);
  await screen.findByText('Borrar mi cuenta');
};
const proveIt = async () => {
  await fireEvent.press(screen.getByTestId('account-send-code'));
  await fireEvent.changeText(await screen.findByLabelText('Código'), '123456');
  return screen.findByTestId('account-delete-confirm');
};

it('says what goes and what stays, and has no red button until the person proves it is them', async () => {
  await open();
  expect(screen.getByText('Personal')).toBeTruthy();
  expect(screen.getByText('Qué se queda en Panadería')).toBeTruthy();
  expect(screen.queryByTestId('account-delete-confirm')).toBeNull();
  expect(screen.queryByLabelText('Continuar con Google')).toBeNull();
  const red = await proveIt();
  expect(mockSendCode).toHaveBeenCalledWith('ana@example.com');
  expect(mockVerifyCode).toHaveBeenCalledWith('ana@example.com', '123456');
  expect(mockClose).not.toHaveBeenCalled();
  await fireEvent.press(red);
  expect(mockClose).toHaveBeenCalledWith('u1');
  expect(mockElsewhere).toHaveBeenCalledTimes(1);
  expect(mockEnter).toHaveBeenCalledWith();
});

it('offers Google only to who came in with it', async () => {
  mockProviders = ['email', 'google'];
  await open();
  expect(screen.getByLabelText('Continuar con Google')).toBeTruthy();
});

it('a wrong code says so, and the red button stays away', async () => {
  mockVerifyCode.mockRejectedValue(new Error('Token has expired or is invalid'));
  await open();
  await fireEvent.press(screen.getByTestId('account-send-code'));
  await fireEvent.changeText(await screen.findByLabelText('Código'), '000000');
  expect(await screen.findByText('El código no vale o ha caducado. Pide otro.')).toBeTruthy();
  // The lists make room, so the error is on the phone's screen.
  expect(screen.queryByText('Qué se borra')).toBeNull();
  expect(screen.queryByTestId('account-delete-confirm')).toBeNull();
});

it('asks again who they are when the sign-in got old, and goes nowhere', async () => {
  mockClose.mockRejectedValue({ message: 'sign in again first', code: '42501', hint: 'reauthenticate' });
  await open();
  const red = await proveIt();
  await act(async () => void fireEvent.press(red));
  expect(await screen.findByText('Ha pasado un rato. Confirma otra vez que eres tú.')).toBeTruthy();
  expect(screen.getByTestId('account-send-code')).toBeTruthy();
  expect(mockEnter).not.toHaveBeenCalled();
});

it('the only owner of a space with others sees it, with the way to its people, and no way to delete', async () => {
  mockSpaces.onlyOwner = [space('t', 'Taller')];
  await open();
  expect(screen.queryByTestId('account-send-code')).toBeNull();
  await fireEvent.press(screen.getByTestId('only-owner-t'));
  expect(mockChoose).toHaveBeenCalledWith('t');
  expect(mockNavigate).toHaveBeenCalledWith('/empresa?seccion=personas');
});

it('held before the tabs, its people open there', async () => {
  mockSpaces.onlyOwner = [space('t', 'Taller')];
  await render(<BeforeTheTabs />);
  await fireEvent.press(await screen.findByTestId('only-owner-t'));
  expect(mockNavigate).toHaveBeenCalledWith('/personas');
});

it('tells what goes from the spaces they are in now, not from those the app opened with', async () => {
  await open();
  expect(mockAccountSpaces).toHaveBeenCalledWith('u1', mockNow);
});

it('opens the people of a space made elsewhere, which this device had not read', async () => {
  mockSpaces.onlyOwner = [space('nuevo', 'Nuevo')];
  await open();
  await fireEvent.press(screen.getByTestId('only-owner-nuevo'));
  expect(mockEnter).toHaveBeenCalledWith('nuevo');
  expect(mockChoose).not.toHaveBeenCalled();
  expect(mockNavigate).toHaveBeenCalledWith('/empresa?seccion=personas');
});
