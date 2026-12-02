import type { Connection, MailServerLookup } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import MailScreen from '@/app/(app)/(tabs)/empresa/conexiones/correo';

// Conexiones › Correo (docs/plans/ongoing/mail-from-direccion.md, slice 1): the organisation's mailboxes, and
// the form that connects one with its address and a password, the server found by the engine or typed.

let mockRole: 'owner' | 'member';
let mockItems: Connection[];
let mockLookup: MailServerLookup;
const mockReload = jest.fn();
const mockFind = jest.fn();
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockPush = jest.fn();
const mockEngine = { url: 'http://engine', token: async () => 't' };

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ success: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a) },
  Stack: { Screen: () => null },
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({
  useActiveOrg: () => ({ active: { id: 'o1', role: mockRole } }),
}));
jest.mock('@/lib/hooks/useConnections', () => ({
  useConnections: () => ({ items: mockItems, reload: mockReload }),
  useEngine: () => mockEngine,
}));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      findMailServer: (...a: unknown[]) => mockFind(...a),
      connectMailbox: (...a: unknown[]) => mockConnect(...a),
      disconnectMailbox: (...a: unknown[]) => mockDisconnect(...a),
    },
    { real: 'all' },
  ),
);

const mailbox = (id: string, hint: string, status: 'ok' | 'failing' = 'ok'): Connection =>
  ({
    id,
    orgId: 'o1',
    kind: 'account',
    provider: 'correo',
    method: 'imap',
    hint,
    settings: {
      host: 'imap.gmail.com',
      port: 993,
      user: hint,
      provider: 'gmail',
    },
    status,
    connectedByName: 'Jaime',
    updatedAt: '2026-12-01T10:00:00Z',
  }) as Connection;

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'owner';
  mockItems = [];
  mockLookup = {
    result: 'found',
    server: {
      host: 'imap.gmail.com',
      port: 993,
      user: 'jaime@gmail.com',
      provider: 'gmail',
    },
  };
  mockFind.mockImplementation(async () => mockLookup);
  mockConnect.mockImplementation(async (_e: unknown, input: { address: string }) => ({
    id: 'm1',
    address: input.address,
  }));
});

async function typeAddress(address: string) {
  await fireEvent.changeText(screen.getByTestId('mail-address'), address);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('mail-next'));
  });
}

describe('connecting a mailbox', () => {
  it('finds the server, says how to get the password from that provider, and checks it with the engine', async () => {
    await render(<MailScreen />);
    expect(screen.getByText('Conectar un buzón')).toBeTruthy();
    await typeAddress(' Jaime@Gmail.com ');
    expect(mockFind).toHaveBeenCalledWith(mockEngine, 'o1', 'jaime@gmail.com');
    expect(screen.getByText(/crea una contraseña de aplicación/)).toBeTruthy();
    expect(screen.getByText('Crear la contraseña de aplicación')).toBeTruthy();
    expect(screen.getByText('Servidor: imap.gmail.com')).toBeTruthy();
    expect(screen.queryByTestId('mail-host')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('mail-password'), 'abcd efgh ijkl mnop');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mail-connect'));
    });
    expect(mockConnect).toHaveBeenCalledWith(mockEngine, {
      orgId: 'o1',
      address: 'jaime@gmail.com',
      password: 'abcd efgh ijkl mnop',
    });
    expect(mockReload).toHaveBeenCalled();
    // The form starts again, for another mailbox.
    expect(screen.getByTestId('mail-address').props.value).toBe('');
    expect(screen.queryByTestId('mail-password')).toBeNull();
  });

  it('asks for the server when nobody knows it, and sends what was typed', async () => {
    mockLookup = { result: 'unknown' };
    await render(<MailScreen />);
    await typeAddress('pepa@tienda.es');
    await fireEvent.changeText(screen.getByTestId('mail-password'), 'clave');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mail-connect'));
    });
    expect(screen.getByText('Escribe el servidor de tu correo.')).toBeTruthy();
    expect(mockConnect).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('mail-host'), ' imap.tienda.es ');
    await fireEvent.changeText(screen.getByTestId('mail-port'), '995');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mail-connect'));
    });
    expect(mockConnect).toHaveBeenCalledWith(mockEngine, {
      orgId: 'o1',
      address: 'pepa@tienda.es',
      password: 'clave',
      server: { host: 'imap.tienda.es', port: 995 },
    });
  });

  it('sends Outlook to the Microsoft 365 card, with no password asked', async () => {
    mockLookup = { result: 'microsoft' };
    await render(<MailScreen />);
    await typeAddress('ana@hotmail.es');
    expect(screen.queryByTestId('mail-password')).toBeNull();
    await fireEvent.press(screen.getByText('Ir a Microsoft 365'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/microsoft');
  });

  it("shows the server's refusal in the provider's words, and refuses an address that isn't one", async () => {
    mockConnect.mockRejectedValue(new EngineError('mailbox_refused', 422, 'Google no acepta la contraseña. Tiene que ser una contraseña de aplicación.'));
    await render(<MailScreen />);
    await fireEvent.changeText(screen.getByTestId('mail-address'), 'no-es-correo');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mail-next'));
    });
    expect(screen.getByText('Esa dirección de correo no es válida.')).toBeTruthy();
    expect(mockFind).not.toHaveBeenCalled();

    await typeAddress('jaime@gmail.com');
    await fireEvent.changeText(screen.getByTestId('mail-password'), 'mi-clave-de-siempre');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mail-connect'));
    });
    expect(screen.getByText('Google no acepta la contraseña. Tiene que ser una contraseña de aplicación.')).toBeTruthy();
  });
});

describe('the mailboxes', () => {
  it('flags one whose password stopped working, puts a new one, and removes one', async () => {
    mockItems = [mailbox('m1', 'jaime@gmail.com', 'failing'), mailbox('m2', 'info@tienda.es')];
    await render(<MailScreen />);
    expect(screen.getByText('Buzones')).toBeTruthy();
    expect(screen.getByText('Revisar')).toBeTruthy();
    expect(screen.getByText('Añadir otro buzón')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('mailbox-jaime@gmail.com'));
    await fireEvent.press(screen.getByTestId('mailbox-new-password'));
    expect(screen.getByText('Nueva contraseña de jaime@gmail.com')).toBeTruthy();
    expect(screen.getByTestId('mail-address').props.value).toBe('jaime@gmail.com');
    // Its own server is there if the lookup can't find it.
    mockLookup = { result: 'unknown' };
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mail-next'));
    });
    expect(screen.getByTestId('mail-host').props.value).toBe('imap.gmail.com');

    await fireEvent.press(screen.getByTestId('mailbox-info@tienda.es'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mailbox-remove'));
    });
    expect(mockDisconnect).toHaveBeenCalledWith(mockEngine, 'o1', 'm2');
    expect(mockReload).toHaveBeenCalled();
  });

  it('a member sees them, and no form', async () => {
    mockRole = 'member';
    mockItems = [mailbox('m1', 'jaime@gmail.com')];
    await render(<MailScreen />);
    expect(screen.getByText('jaime@gmail.com')).toBeTruthy();
    expect(screen.queryByTestId('mail-address')).toBeNull();
    expect(screen.getByText(/Solo quien es propietario/)).toBeTruthy();
  });
});
