import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Linking, StyleSheet } from 'react-native';
import Cerrar from '@/app/(app)/(tabs)/empresa/cerrar';
import Editar from '@/app/(app)/(tabs)/empresa/editar';
import EspacioCerrado from '@/app/(app)/espacio-cerrado';
import { EXPORTS_READY } from '@/lib/env';

// Closing a company, and the screen it leaves: its day, the way back, and «Descargar todo» only where the
// environment keeps its links out of the request log.

let mockRole: 'owner' | 'member' = 'owner';
let mockReady = true;
let mockActive: string | null = 'o1';
let mockOrgs: object[] = [];
let mockParams: { id?: string } = {};
let mockMine: object[] = [];
const order: string[] = [];
const mockClose = jest.fn();
const mockReopen = jest.fn();
const mockEnter = jest.fn(async (id?: string) => void order.push(`enter ${id ?? ''}`));
const mockSetParams = jest.fn();
const mockReplace = jest.fn((p: string) => void order.push(p));

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({}) }));
jest.mock('@/lib/myPhoto', () => ({}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/env', () =>
  Object.defineProperty({ ...jest.requireActual('@/lib/env'), engineUrl: 'https://engine.test' }, 'exportsReady', { get: () => mockReady }),
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: (p: string) => mockPush(p), replace: (p: string) => mockReplace(p), setParams: (p: object) => mockSetParams(p) }, useLocalSearchParams: () => mockParams }));
jest.mock('@/components/ghost/GhostViewer', () => ({ GhostViewer: () => null }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: mockActive === 'o1' ? { id: 'o1', name: 'Panadería Sol', kind: 'company', role: mockRole } : mockActive ? { id: mockActive } : null, organizations: mockOrgs, enter: mockEnter }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ signOut: jest.fn() }) }));
const mockReload = jest.fn();
let mockUnread: string | null = null;
jest.mock('@/lib/closingSpaces', () => ({
  useClosingSpaces: () => ({ mine: mockMine, known: true, error: mockUnread, reload: mockReload }),
  closeSpace: (s: { id: string }, typed: string) => mockClose(s.id, typed),
  reopenSpace: (id: string) => mockReopen(id),
  refreshClosingSpaces: async () => void order.push('refresh'),
}));
jest.mock('@/components/SpaceAvatar', () => ({ SpaceAvatar: () => null }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      exportAddress: async (_: unknown, url: string, id: string) => `${url}/exports/gex_${id}`,
    },
    { real: ['isItsName'] },
  ),
);

beforeEach(() => {
  jest.clearAllMocks();
  order.length = 0;
  mockRole = 'owner';
  mockReady = true;
  mockActive = 'o1';
  mockUnread = null;
  mockOrgs = [];
  mockParams = {};
  mockMine = [{ id: 'o1', name: 'Panadería Sol', kind: 'company', logoPath: null, role: 'owner', closesOn: '2999-01-22T10:00:00Z' }];
  mockClose.mockResolvedValue('2999-01-22T10:00:00Z');
  mockReopen.mockResolvedValue(undefined);
});

it('has no red button until its name is typed, then closes it and shows its day', async () => {
  await render(<Cerrar />);
  expect(screen.getByTestId('close-org-confirm')).toBeDisabled();
  await fireEvent.changeText(screen.getByTestId('close-org-name'), 'Panadería');
  expect(screen.getByTestId('close-org-confirm')).toBeDisabled();
  await fireEvent.changeText(screen.getByTestId('close-org-name'), ' panadería sol ');
  await act(async () => void fireEvent.press(screen.getByTestId('close-org-confirm')));
  expect(mockClose).toHaveBeenCalledWith('o1', ' panadería sol ');
  expect(order).toEqual(['enter ', '/espacio-cerrado?id=o1']);
});

it('a member can’t', async () => {
  mockRole = 'member';
  await render(<Cerrar />);
  expect(screen.queryByTestId('close-org-confirm')).toBeNull();
});

it('refused, it stays where it was and says why', async () => {
  mockClose.mockRejectedValue({ message: 'only an owner closes the organisation', code: '42501' });
  await render(<Cerrar />);
  await fireEvent.changeText(screen.getByTestId('close-org-name'), 'Panadería Sol');
  await act(async () => void fireEvent.press(screen.getByTestId('close-org-confirm')));
  expect(screen.getByText('Solo quien es propietario puede hacerlo.')).toBeTruthy();
  expect(order).toEqual([]);
});

it('closed, it shows its day and comes back', async () => {
  await render(<EspacioCerrado />);
  expect(screen.getByText('Panadería Sol se borra el 22 de enero de 2999')).toBeTruthy();
  expect(screen.getByText('Salir')).toBeTruthy();
  await act(async () => void fireEvent.press(screen.getByTestId('space-reopen')));
  expect(mockReopen).toHaveBeenCalledWith('o1');
  expect(order).toEqual(['enter o1', 'refresh', '/']);
});

it('with another space, there is a way back to it instead of signing out', async () => {
  mockOrgs = [{ id: 'o2' }];
  mockActive = 'o2';
  await render(<EspacioCerrado />);
  await act(async () => void fireEvent.press(screen.getByText('Volver')));
  expect(order).toEqual(['/']);
  expect(screen.queryByText('Salir')).toBeNull();
  expect(screen.queryByTestId('space-start-other')).toBeNull();
  expect(screen.queryByTestId('delete-account')).toBeNull();
});

it('their only one closed, the account can be deleted from there', async () => {
  mockActive = null;
  await render(<EspacioCerrado />);
  await fireEvent.press(screen.getByTestId('delete-account'));
  expect(mockPush).toHaveBeenCalledWith('/borrar-cuenta');
});

it('says so when it is no longer closing', async () => {
  mockParams = { id: 'o9' };
  mockActive = null;
  await render(<EspacioCerrado />);
  expect(screen.getByText('Ya no se está cerrando')).toBeTruthy();
  // Its list of spaces is from before: read again, it opens if someone brought it back.
  await act(async () => void fireEvent.press(screen.getByText('Volver')));
  expect(order).toEqual(['enter o9', '/']);
});

it('that it could not be read is not that it came back', async () => {
  mockMine = [];
  mockUnread = 'Sin conexión.';
  await render(<EspacioCerrado />);
  expect(screen.queryByText('Ya no se está cerrando')).toBeNull();
  await fireEvent.press(screen.getByText('Reintentar'));
  expect(mockReload).toHaveBeenCalled();
});

it('brought back but its spaces unread, it stays, says so, and goes on when asked again', async () => {
  mockEnter.mockRejectedValueOnce(new TypeError('Network request failed'));
  await render(<EspacioCerrado />);
  await act(async () => void fireEvent.press(screen.getByTestId('space-reopen')));
  expect(order).toEqual([]);
  await act(async () => void fireEvent.press(screen.getByTestId('space-reopen')));
  expect(order).toEqual(['enter o1', 'refresh', '/']);
});

it('with nothing open, it leads to the others they closed', async () => {
  mockActive = null;
  mockMine = [...mockMine, { id: 'o2', name: 'Taller', kind: 'company', logoPath: null, role: 'owner', closesOn: '2999-02-22T10:00:00Z' }];
  await render(<EspacioCerrado />);
  await fireEvent.press(screen.getByTestId('closing-o2'));
  expect(mockSetParams).toHaveBeenCalledWith({ id: 'o2' });
});

describe('«Descargar todo»', () => {
  // A row that drew nothing still counted as the first, and left its line on top of «Cerrar».
  it.each([true, false])('in «Nombre y logo», «Cerrar» has a line above only with it there (%s)', async (ready) => {
    mockReady = ready;
    await render(<Editar />);
    expect(!!screen.queryByTestId('export-all')).toBe(ready);
    const lined = within(screen.getByTestId('close-org')).queryAllByText(/./).some((t) => {
      for (let n = t.parent; n && n.props.testID !== 'close-org'; n = n.parent) if (StyleSheet.flatten(n.props.style)?.borderTopWidth) return true;
      return false;
    });
    expect(lined).toBe(ready);
  });

  it('opens the link on both screens where the environment offers it', async () => {
    const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { unmount } = await render(<Cerrar />);
    await act(async () => void fireEvent.press(screen.getByTestId('export-all')));
    await unmount();
    await render(<EspacioCerrado />);
    await act(async () => void fireEvent.press(screen.getByTestId('export-all')));
    expect(opened.mock.calls).toEqual([['https://engine.test/exports/gex_o1'], ['https://engine.test/exports/gex_o1']]);
  });

  it('is nowhere otherwise', async () => {
    mockReady = false;
    const { unmount } = await render(<Cerrar />);
    expect(screen.queryByText('Descargar todo')).toBeNull();
    expect(screen.queryByText('Antes, si quieres')).toBeNull();
    await unmount();
    await render(<EspacioCerrado />);
    expect(screen.queryByText('Descargar todo')).toBeNull();
  });

  // Turn one on only once scripts/setup-env.sh has run on it (docs/plans/ongoing/leave-and-export.md).
  it('is off in production until its request log leaves the links out', () => {
    expect(EXPORTS_READY).toEqual({ dev: true, beta: true, prod: false });
  });
});
