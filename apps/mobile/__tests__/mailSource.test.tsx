import type { AccountAskPart, Connection } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import AddConnection from '@/app/(app)/(tabs)/empresa/conexiones/anadir';
import MyInvestorScreen from '@/app/(app)/(tabs)/empresa/conexiones/myinvestor';
import { AccountAskCard } from '@/components/chat/AccountAskCard';
import type { AskControls } from '@/lib/hooks/useAccountAsks';

// MyInvestor (docs/plans/ongoing/personal-finance.md): read from the operation mails it sends to a connected
// mailbox. Without one, the way is Correo first; with one, «Conectar» and the engine picks the mailbox.

let mockRole: 'owner' | 'member';
let mockItems: Connection[];
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockReload = jest.fn(async () => {});
const mockPush = jest.fn();
const mockEngine = { url: 'http://engine', token: async () => 't' };

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ success: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: (...a: unknown[]) => mockPush(...a) }, Stack: { Screen: () => null } }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole, previewConnectors: ['myinvestor'] } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({
  useConnections: () => ({ items: mockItems, reload: mockReload }),
  useEngine: () => mockEngine,
  reloadConnections: () => mockReload(),
}));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      connectMailSource: (...a: unknown[]) => mockConnect(...a),
      disconnectMailSource: (...a: unknown[]) => mockDisconnect(...a),
      listConnectorRequests: async () => [],
    },
    { real: ['EngineError'] },
  ),
);

const row = (over: Partial<Connection> & { settings?: Record<string, unknown> }): Connection =>
  ({ orgId: 'o1', kind: 'account', status: 'ok', connectedByName: 'Jaime', updatedAt: '2026-12-01T10:00:00Z', settings: {}, ...over }) as unknown as Connection;
const mailbox = (id: string, address: string, status: 'ok' | 'failing' = 'ok') => row({ id, provider: 'correo', method: 'imap', hint: address, status });
const myInvestor = (mailboxId: string) => row({ id: 'mi1', provider: 'myinvestor', method: 'mail', hint: 'MyInvestor', settings: { mailboxId } });

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'owner';
  mockItems = [];
  mockConnect.mockResolvedValue({ id: 'mi1', mailboxId: 'mb1' });
});

describe('Conexiones › MyInvestor', () => {
  it('without a mailbox, sends to Correo first', async () => {
    await render(<MyInvestorScreen />);
    expect(screen.getByText('MyInvestor se lee de sus correos de operaciones')).toBeTruthy();
    expect(screen.queryByTestId('mail-source-connect')).toBeNull();
    await fireEvent.press(screen.getByText('Conectar tu correo'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/correo');
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it('with a mailbox, says where it looks and connects', async () => {
    mockItems = [mailbox('mb1', 'ana@gmail.com'), mailbox('mb2', 'old@yahoo.es', 'failing')];
    await render(<MyInvestorScreen />);
    expect(screen.getByText(/ana@gmail\.com/)).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mail-source-connect'));
    });
    expect(mockConnect).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', provider: 'myinvestor' });
    expect(mockReload).toHaveBeenCalled();
    expect(screen.getByText(/^Conectado\./)).toBeTruthy();
  });

  it('says when no mailbox holds its mails or none could be read (the engine’s words), when the space is outside the preview, and anything else', async () => {
    mockItems = [mailbox('mb1', 'ana@gmail.com')];
    await render(<MyInvestorScreen />);
    const tryWith = async (e: EngineError) => {
      mockConnect.mockRejectedValueOnce(e);
      await act(async () => {
        await fireEvent.press(screen.getByTestId('mail-source-connect'));
      });
    };
    await tryWith(new EngineError('no_mail', 409, 'No encontramos correos de MyInvestor en tus buzones conectados.'));
    expect(screen.getByText('No encontramos correos de MyInvestor en tus buzones conectados.')).toBeTruthy();
    await tryWith(new EngineError('not_in_preview', 403, 'not in preview'));
    expect(screen.getByText('MyInvestor aún no está disponible en este espacio.')).toBeTruthy();
    await tryWith(new EngineError('mail_unavailable', 502, 'No hemos podido leer tus buzones. Prueba otra vez en un momento.'));
    expect(screen.getByText('No hemos podido leer tus buzones. Prueba otra vez en un momento.')).toBeTruthy();
    await tryWith(new EngineError('failed', 500, 'internal detail'));
    expect(screen.getByText('No se ha podido. Inténtalo otra vez.')).toBeTruthy();
  });

  it('connected: the mailbox it reads, and «Quitar» asks first', async () => {
    mockItems = [mailbox('mb1', 'ana@gmail.com'), myInvestor('mb1')];
    await render(<MyInvestorScreen />);
    expect(screen.getByText('ana@gmail.com')).toBeTruthy();
    expect(screen.queryByText('Revisar')).toBeNull();
    expect(screen.queryByTestId('mail-source-connect')).toBeNull();
    await fireEvent.press(screen.getByText('Quitar MyInvestor'));
    expect(mockDisconnect).not.toHaveBeenCalled();
    await act(async () => {
      await fireEvent.press(screen.getByText('Quitar'));
    });
    expect(mockDisconnect).toHaveBeenCalledWith(mockEngine, 'o1', 'myinvestor');
    expect(mockReload).toHaveBeenCalled();
  });

  it('its mailbox gone or failing: «Revisar» opens Correo', async () => {
    mockItems = [mailbox('mb1', 'ana@gmail.com', 'failing'), myInvestor('mb1')];
    const { rerender } = await render(<MyInvestorScreen />);
    await fireEvent.press(screen.getByText('Revisar'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/correo');
    mockItems = [myInvestor('mb1')];
    await rerender(<MyInvestorScreen />);
    expect(screen.getByText('Revisar')).toBeTruthy();
  });

  it('a member reads it, with nothing to connect or remove', async () => {
    mockRole = 'member';
    mockItems = [mailbox('mb1', 'ana@gmail.com')];
    await render(<MyInvestorScreen />);
    expect(screen.queryByTestId('mail-source-connect')).toBeNull();
    expect(screen.getByText(/Solo quien es propietario/)).toBeTruthy();
  });

  it('«Añadir conexión» opens this page for MyInvestor', async () => {
    await render(<AddConnection />);
    await act(async () => {
      await fireEvent.press(screen.getByTestId('connector-myinvestor'));
    });
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/myinvestor');
  });
});

describe('an agent asking for MyInvestor in the chat', () => {
  const ask: AccountAskPart = { type: 'account_ask', askId: 'k1', connector: 'myinvestor', name: 'MyInvestor', why: 'Para ver tus fondos', need: 'connect', status: 'open' };
  const controls = (over: Partial<AskControls> = {}): AskControls => ({
    canConnect: true,
    orgId: 'o1',
    owners: ['Ana'],
    requested: () => false,
    resuming: () => false,
    act: jest.fn(async () => null),
    accountIn: jest.fn(async () => null),
    connectBank: jest.fn(async () => null),
    offered: () => undefined,
    offerPassword: async () => false,
    ...over,
  });

  it('connects it in the card, gives it to the agent, and the agent goes on', async () => {
    mockItems = [mailbox('mb1', 'ana@gmail.com')];
    const c = controls();
    await render(<AccountAskCard ask={ask} controls={c} />);
    await fireEvent.press(screen.getByText('Conectar MyInvestor'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mail-source-connect'));
    });
    expect(mockConnect).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', provider: 'myinvestor' });
    expect(c.accountIn).toHaveBeenCalledWith(ask);
    expect(c.act).not.toHaveBeenCalled();
  });

  it('without a mailbox, the card sends to Correo first', async () => {
    const c = controls();
    await render(<AccountAskCard ask={ask} controls={c} />);
    await fireEvent.press(screen.getByText('Conectar MyInvestor'));
    await fireEvent.press(screen.getByText('Conectar tu correo'));
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/correo');
    expect(c.accountIn).not.toHaveBeenCalled();
  });
});
