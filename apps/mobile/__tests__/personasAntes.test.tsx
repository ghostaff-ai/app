import { fireEvent, render, screen } from '@testing-library/react-native';
import Personas from '@/app/(app)/personas';

// A company's people for an owner held before the tabs, on the way to deleting their account.

const mockPush = jest.fn();
let mockMembers: { members: object[]; loading: boolean; error: string | null };
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: (p: string) => mockPush(p) } }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', name: 'Panadería', kind: 'company', role: 'owner', displayName: 'Ana' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } } }) }));
jest.mock('@/lib/hooks/useChat', () => ({ useMembers: () => mockMembers }));
jest.mock('@/components/chat/Avatar', () => ({ Avatar: () => null }));

const people = [
  { userId: 'ana', displayName: 'Ana', role: 'owner' },
  { userId: 'luis', displayName: 'Luis', role: 'member' },
];

it('opens someone where a person held there can go, not inside the tabs', async () => {
  mockMembers = { members: people, loading: false, error: null };
  await render(<Personas />);
  await fireEvent.press(screen.getByTestId('person-luis'));
  expect(mockPush).toHaveBeenCalledWith('/persona/luis');
});

it('says why when the people can’t be read', async () => {
  mockMembers = { members: [], loading: false, error: 'Sin conexión' };
  await render(<Personas />);
  expect(screen.getByText('Sin conexión')).toBeTruthy();
});
