import { act, fireEvent, render, screen } from '@testing-library/react-native';
import InstruccionesDelAgente from '@/app/(app)/agente/[id]/instrucciones';

// An agent's instructions (agent-builder.md, slice 4): read by whoever sees it, changed only by talking.

let mockRole: 'owner' | 'member' = 'owner';
let mockText: string | null | Error = 'Lees las facturas.';
let mockAgent: Record<string, unknown> = {};
const mockAdjust = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: (f: () => void) => require('react').useEffect(() => f(), [f]),
  useLocalSearchParams: () => ({ id: 'a1' }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole } }) }));
jest.mock('@/lib/hooks/useAgents', () => ({
  useAgent: () => {
    const agent = { id: 'a1', orgId: 'o1', name: 'Cuentas', isMain: false, runner: 'chat', ...mockAgent };
    return { agent, team: [agent, { id: 'm', name: 'Dirección', isMain: true }], error: null };
  },
}));
// isMainAgent lives in settings.ts, which loads after the fake is asked for: given here.
jest.mock('@ghostaff/shared/services', () => ({
  ...require('@/test/fakeServices').fakeServices({
    getAgentInstructions: async () => {
      if (mockText instanceof Error) throw mockText;
      return mockText;
    },
    adjustAgent: (...a: unknown[]) => mockAdjust(...a),
  }),
  isMainAgent: (a: { isMain: boolean }) => a.isMain,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'owner';
  mockText = 'Lees las facturas.';
  mockAgent = {};
  mockAdjust.mockResolvedValue({ id: 'd1' });
});

it('shows them, and opens the conversation where an owner adjusts them', async () => {
  await render(<InstruccionesDelAgente />);
  expect(await screen.findByText('Lees las facturas.')).toBeOnTheScreen();
  await act(async () => fireEvent.press(screen.getByText('Ajustar con Dirección')));
  expect(mockAdjust).toHaveBeenCalledWith({}, 'a1');
  expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/nuevo-agente?draft=d1');
});

it('says why the conversation could not open', async () => {
  mockAdjust.mockRejectedValue(new Error('boom'));
  await render(<InstruccionesDelAgente />);
  await act(async () => fireEvent.press(await screen.findByTestId('agent-adjust')));
  expect(jest.requireMock('expo-router').router.push).not.toHaveBeenCalled();
  expect(screen.getByText(require('@ghostaff/shared').describeError(new Error('boom')).text)).toBeOnTheScreen();
});

it('only shows them to a member', async () => {
  mockRole = 'member';
  await render(<InstruccionesDelAgente />);
  expect(await screen.findByText('Lees las facturas.')).toBeOnTheScreen();
  expect(screen.queryByTestId('agent-adjust')).toBeNull();
});

it('says when it has none', async () => {
  mockText = null;
  await render(<InstruccionesDelAgente />);
  expect(await screen.findByText('Cuentas aún no tiene instrucciones')).toBeOnTheScreen();
  expect(screen.getByTestId('agent-adjust')).toBeOnTheScreen();
});

it('offers to try again when they could not be read', async () => {
  mockText = new Error('boom');
  await render(<InstruccionesDelAgente />);
  expect(await screen.findByText('No hemos podido abrirlas')).toBeOnTheScreen();
  mockText = 'Lees las facturas.';
  await act(async () => fireEvent.press(screen.getByText('Reintentar')));
  expect(await screen.findByText('Lees las facturas.')).toBeOnTheScreen();
});
