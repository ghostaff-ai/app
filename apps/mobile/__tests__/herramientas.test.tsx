import type { Agent, Connection } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Herramientas from '@/app/(app)/herramientas/[id]';

// Which accounts one agent may use: a provider with several accounts (an organisation's mailboxes) is one
// switch, given or not as a whole (mail-from-direccion.md, slice 1).

const mockSetAccounts = jest.fn();
const account = (id: string, provider: string, hint: string) => ({ id, kind: 'account', provider, hint, status: 'ok' }) as Connection;
const mockItems = [
  account('c1', 'correo', 'jaime@gmail.com'),
  account('c2', 'correo', 'info@tienda.es'),
  account('g1', 'google', 'jaime@gmail.com'),
  // One a newer catalogue added: this build leaves it out instead of crashing.
  account('x1', 'nuevo', 'x@y.z'),
];

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: 'a1' }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useConnections: () => ({ items: mockItems, loading: false }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getAgent: async () => ({ id: 'a1', orgId: 'o1', name: 'Dirección', accounts: null }) as Agent,
    setAgentAccounts: (...a: unknown[]) => mockSetAccounts(...a),
  }),
);

it('shows each provider once, with all its accounts, and gives or takes them together', async () => {
  await render(<Herramientas />);
  expect(screen.getAllByText('Correo')).toHaveLength(1);
  expect(screen.getByText('jaime@gmail.com, info@tienda.es')).toBeOnTheScreen();
  await act(async () => {
    await fireEvent(screen.getByLabelText('Dirección usa Correo'), 'valueChange', false);
  });
  expect(mockSetAccounts).toHaveBeenCalledWith({}, 'a1', ['google']);
});
