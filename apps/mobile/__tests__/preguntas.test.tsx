import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Preguntas from '@/app/(app)/(tabs)/empresa/preguntas';

// «Preguntas de Dirección»: a switch turns the moment it is touched (AGENTS.md, «It feels instant»), and goes back
// with why if the database refuses.

const mockCreate = jest.fn();
const mockPause = jest.fn();
const mockReload = jest.fn(async () => {});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('@/lib/haptics', () => ({ selection: jest.fn() }));
jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', kind: 'personal' } }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [{ id: 'a1', main: true }], loading: false }) }));
jest.mock('@/lib/hooks/useRoutines', () => ({ useRoutines: () => ({ items: [], loading: false, error: null, reload: mockReload }) }));
jest.mock('@ghostaff/shared/services', () => ({
  isMainAgent: (a: { main?: boolean }) => !!a.main,
  createCheckIn: (...a: unknown[]) => mockCreate(...a),
  setRoutinePaused: (...a: unknown[]) => mockPause(...a),
}));

const toggle = () => screen.getByTestId('check-in-dia-switch');

beforeEach(() => jest.clearAllMocks());

it('turns on at once, before the database answers', async () => {
  mockCreate.mockReturnValue(new Promise(() => {}));
  await render(<Preguntas />);
  expect(toggle().props.value).toBe(false);
  await fireEvent(toggle(), 'valueChange', true);
  expect(mockCreate).toHaveBeenCalledWith({}, 'a1', 'dia');
  expect(toggle().props.value).toBe(true);
});

it('goes back off with why when it is refused', async () => {
  let refuse: (e: Error) => void = () => {};
  mockCreate.mockReturnValue(new Promise((_, rej) => (refuse = rej)));
  await render(<Preguntas />);
  await fireEvent(toggle(), 'valueChange', true);
  await act(async () => refuse(new Error('sin red')));
  expect(toggle().props.value).toBe(false);
  expect(screen.getByText('No se ha guardado. Vuelve a intentarlo en un momento.')).toBeTruthy();
});
