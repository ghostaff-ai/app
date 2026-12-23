import { fireEvent, render, screen } from '@testing-library/react-native';
import ConnectAi from '@/app/(app)/conectar-ia';

// The step that holds an owner until their agents have an AI account to run on.

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: (p: string) => mockPush(p) } }));
jest.mock('@/components/ghost/GhostViewer', () => ({ GhostViewer: () => null }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ signOut: jest.fn() }) }));
const mockOrg = { id: 'o1', name: 'Panadería', kind: 'company' };
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ organizations: [mockOrg], active: mockOrg, choose: jest.fn() }) }));

it('an owner held here can delete their account', async () => {
  await render(<ConnectAi />);
  await fireEvent.press(screen.getByText('Borrar mi cuenta'));
  expect(mockPush).toHaveBeenCalledWith('/borrar-cuenta');
});
