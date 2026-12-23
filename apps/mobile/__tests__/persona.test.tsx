import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Persona from '@/app/(app)/(tabs)/empresa/persona/[id]';

// Someone's page in Empresa › Personas: an owner changes their role and takes them out; on your own, you leave.

let mockId: string;
let mockRole: 'owner' | 'member';
let mockMembers: { userId: string; displayName: string; role: 'owner' | 'member' }[];
const mockReload = jest.fn(async () => {});
const mockEnter = jest.fn(async () => {});
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockSetRole = jest.fn();
const mockRemove = jest.fn();
const mockLeave = jest.fn();
const mockConnected = jest.fn();

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { back: () => mockBack(), replace: (p: string) => mockReplace(p) }, useLocalSearchParams: () => ({ id: mockId }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', name: 'Panadería', kind: 'company', role: mockRole }, enter: mockEnter }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } } }) }));
jest.mock('@/lib/hooks/useChat', () => ({ useMembers: () => ({ members: mockMembers, loading: false, reload: mockReload }) }));
jest.mock('@/components/chat/Avatar', () => ({ Avatar: () => null }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    setMemberRole: (...a: unknown[]) => mockSetRole(...a.slice(1)),
    removeMember: (...a: unknown[]) => mockRemove(...a.slice(1)),
    leaveOrganization: (...a: unknown[]) => mockLeave(...a.slice(1)),
    connectionsOfMember: () => mockConnected(),
  }),
);

beforeEach(() => {
  jest.clearAllMocks();
  mockId = 'luis';
  mockRole = 'owner';
  mockMembers = [
    { userId: 'ana', displayName: 'Ana', role: 'owner' },
    { userId: 'luis', displayName: 'Luis', role: 'member' },
  ];
  for (const f of [mockSetRole, mockRemove, mockLeave]) f.mockResolvedValue(undefined);
  mockConnected.mockResolvedValue([{ id: 'c', kind: 'account', provider: 'google', hint: 'luis@example.com', settings: {}, label: null, status: 'ok' }]);
});

const open = async () => {
  await render(<Persona />);
  await act(async () => {});
};

it('an owner makes them an owner, shown at once, and back when it is refused', async () => {
  let refuse!: (e: unknown) => void;
  mockSetRole.mockReturnValue(new Promise((_, no) => (refuse = no)));
  await open();
  await fireEvent.press(screen.getByTestId('role-owner'));
  expect(mockSetRole).toHaveBeenCalledWith('o1', 'luis', 'owner');
  expect(screen.getByTestId('role-owner')).toBeChecked();
  await act(async () => refuse({ message: 'only an owner changes a role', code: '42501' }));
  expect(screen.getByTestId('role-member')).toBeChecked();
  expect(screen.getByText('Solo quien es propietario puede hacerlo.')).toBeTruthy();
});

it('an owner takes them out only after confirming, told what stops', async () => {
  await open();
  await fireEvent.press(screen.getByTestId('person-out'));
  expect(screen.getByText(/luis@example\.com/)).toBeTruthy();
  expect(mockRemove).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('person-out-confirm'));
  expect(mockRemove).toHaveBeenCalledWith('o1', 'luis');
  expect(mockLeave).not.toHaveBeenCalled();
  expect(mockBack).toHaveBeenCalled();
});

it('on your own page you leave, and have no role to change', async () => {
  mockId = 'ana';
  mockRole = 'member';
  mockMembers = [{ userId: 'ana', displayName: 'Ana', role: 'member' }, { userId: 'luis', displayName: 'Luis', role: 'owner' }];
  await open();
  expect(screen.queryByTestId('role-owner')).toBeNull();
  await fireEvent.press(screen.getByText('Salir de Panadería'));
  await fireEvent.press(screen.getByTestId('person-out-confirm'));
  expect(mockLeave).toHaveBeenCalledWith('o1');
  expect(mockRemove).not.toHaveBeenCalled();
  expect(mockEnter).toHaveBeenCalledWith();
  expect(mockReplace).toHaveBeenCalledWith('/');
});

it('the only owner can’t leave, and is told what to do first', async () => {
  mockId = 'ana';
  await open();
  expect(screen.queryByTestId('person-out')).toBeNull();
  expect(screen.getByText('Para salir, haz propietario a otra persona antes.')).toBeTruthy();
});

it('a member sees nothing to change on someone else’s page', async () => {
  mockRole = 'member';
  await open();
  expect(screen.queryByTestId('role-owner')).toBeNull();
  expect(screen.queryByTestId('person-out')).toBeNull();
});
