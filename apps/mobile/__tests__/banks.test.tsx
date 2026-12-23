import type { Connection } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AddConnection from '@/app/(app)/(tabs)/empresa/conexiones/anadir';
import BanksScreen from '@/app/(app)/(tabs)/empresa/conexiones/banco';
import { bankExpiry, banksInOrder, matchBanks } from '@/lib/banks';

// Conexiones › Banco (docs/plans/ongoing/personal-finance.md): the organisation's banks, read over PSD2, each with
// its accounts and when its permission ends, and the picker that connects one by signing in at the bank.

let mockRole: 'owner' | 'member';
let mockItems: Connection[];
const mockReload = jest.fn();
const mockList = jest.fn();
const mockStart = jest.fn();
const mockFinish = jest.fn();
const mockDisconnect = jest.fn();
const mockAuth = jest.fn();
const mockPush = jest.fn();
const mockEngine = { url: 'http://engine', token: async () => 't' };

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ success: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(), openAuthSessionAsync: (...a: unknown[]) => mockAuth(...a) }));
jest.mock('expo-linking', () => ({
  createURL: (path: string) => `ghostaff://${path.replace(/^\/+/, '')}`,
  parse: (url: string) => ({ queryParams: Object.fromEntries(new URL(url).searchParams) }),
}));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: (...a: unknown[]) => mockPush(...a) }, Stack: { Screen: () => null } }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole, previewConnectors: ['banco'] } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({
  useConnections: () => ({ items: mockItems, reload: mockReload }),
  useEngine: () => mockEngine,
}));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listBanks: (...a: unknown[]) => mockList(...a),
      startBankConnect: (...a: unknown[]) => mockStart(...a),
      finishBankConnect: (...a: unknown[]) => mockFinish(...a),
      disconnectBank: (...a: unknown[]) => mockDisconnect(...a),
      listConnectorRequests: async () => [],
    },
    { real: ['EngineError'] },
  ),
);

const bank = (id: string, hint: string, over: Partial<Connection> & { validUntil?: string; labels?: string[] } = {}): Connection =>
  ({
    id,
    orgId: 'o1',
    kind: 'account',
    provider: 'banco',
    method: 'psd2',
    hint,
    settings: {
      validUntil: over.validUntil ?? '2099-03-03T10:00:00Z',
      accounts: (over.labels ?? ['cuenta EUR ···1234']).map((label) => ({ label, currency: 'EUR', ibanLast4: '1234', kind: 'current' })),
    },
    status: over.status ?? 'ok',
    connectedByName: 'Jaime',
    updatedAt: '2026-12-01T10:00:00Z',
  }) as unknown as Connection;

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'owner';
  mockItems = [];
  mockList.mockResolvedValue(['Abanca', 'BBVA', 'Revolut', 'CaixaBank', 'imagin', 'Banco Sabadell']);
  mockStart.mockResolvedValue({ url: 'https://bank.example/auth' });
  mockAuth.mockResolvedValue({ type: 'success', url: 'ghostaff://empresa/conexiones/banco?connected=banco&state=s1&code=c1' });
  mockFinish.mockResolvedValue('ok');
});

const names = () => screen.getAllByTestId(/^bank-pick-/).map((n) => n.props.testID.replace('bank-pick-', ''));

async function openPicker(label = 'Conectar otro banco') {
  await act(async () => {
    await fireEvent.press(screen.getByText(label));
  });
}

describe('the banks', () => {
  it('lists each bank with its accounts and when its permission ends, and flags one that needs a look', async () => {
    mockItems = [bank('b1', 'CaixaBank', { labels: ['cuenta EUR ···1234', 'hucha EUR 2'] }), bank('b2', 'Revolut', { status: 'failing', validUntil: '2026-01-05T10:00:00Z', labels: ['cuenta EUR ···9876'] })];
    await render(<BanksScreen />);
    expect(screen.getByText('Conecta tus bancos. Solo leer: nunca mueven dinero.')).toBeTruthy();
    expect(screen.getByText('CaixaBank')).toBeTruthy();
    expect(screen.getByText('cuenta EUR ···1234')).toBeTruthy();
    expect(screen.getByText('hucha EUR 2')).toBeTruthy();
    expect(screen.getByText('Caduca el 3 de marzo')).toBeTruthy();
    expect(screen.getByText('Revolut')).toBeTruthy();
    expect(screen.getByText('Caducó el 5 de enero')).toBeTruthy();
    expect(screen.getByText('Revisar')).toBeTruthy();
    expect(screen.getByText('Conectar otro banco')).toBeTruthy();
  });

  it('«Revisar» signs in at that same bank again', async () => {
    mockItems = [bank('b2', 'Revolut', { status: 'failing' })];
    await render(<BanksScreen />);
    await act(async () => {
      await fireEvent.press(screen.getByText('Revisar'));
    });
    expect(mockStart).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', bank: 'Revolut', returnTo: 'ghostaff://empresa/conexiones/banco' });
    expect(mockList).not.toHaveBeenCalled();
  });

  it('«Quitar» asks first, then takes the bank away', async () => {
    mockItems = [bank('b1', 'CaixaBank')];
    await render(<BanksScreen />);
    await fireEvent.press(screen.getByText('Quitar este banco'));
    expect(mockDisconnect).not.toHaveBeenCalled();
    expect(screen.getByText(/dejarán de ver sus saldos y movimientos/)).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByText('Quitar'));
    });
    expect(mockDisconnect).toHaveBeenCalledWith(mockEngine, 'o1', 'b1');
    expect(mockReload).toHaveBeenCalled();
  });

  it('a member sees them, and nothing to connect or remove', async () => {
    mockRole = 'member';
    mockItems = [bank('b1', 'CaixaBank')];
    await render(<BanksScreen />);
    expect(screen.getByText('CaixaBank')).toBeTruthy();
    expect(screen.queryByText('Conectar otro banco')).toBeNull();
    expect(screen.queryByText('Quitar este banco')).toBeNull();
    expect(screen.queryByText('Renovar')).toBeNull();
    expect(screen.getByText(/Solo quien es propietario/)).toBeTruthy();
  });
});

describe('connecting a bank', () => {
  it('«Conectar otro banco» shows the banks, the usual ones first, and a search', async () => {
    mockItems = [bank('b1', 'BBVA')];
    await render(<BanksScreen />);
    await openPicker();
    expect(mockList).toHaveBeenCalledWith(mockEngine, 'o1');
    expect(names()).toEqual(['CaixaBank', 'imagin', 'Revolut', 'Abanca', 'Banco Sabadell', 'BBVA']);
    await fireEvent.changeText(screen.getByLabelText('Buscar tu banco'), 'sabádell');
    expect(names()).toEqual(['Banco Sabadell']);
    await fireEvent.changeText(screen.getByLabelText('Buscar tu banco'), 'ningunbanco');
    expect(screen.getByText('No encontramos ese banco.')).toBeTruthy();
  });

  it('picking CaixaBank signs in there and finishes the connect with its code', async () => {
    await render(<BanksScreen />);
    await openPicker('Conectar un banco');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('bank-pick-CaixaBank'));
    });
    expect(mockStart).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', bank: 'CaixaBank', returnTo: 'ghostaff://empresa/conexiones/banco' });
    expect(mockAuth).toHaveBeenCalledWith('https://bank.example/auth', 'ghostaff://empresa/conexiones/banco', undefined);
    expect(mockFinish).toHaveBeenCalledWith(mockEngine, { state: 's1', code: 'c1' });
    expect(mockReload).toHaveBeenCalled();
    expect(screen.getByText(/^Conectado\./)).toBeTruthy();
    expect(screen.queryByTestId('bank-pick-CaixaBank')).toBeNull();
  });

  it('says when the person cancelled, and when the bank failed', async () => {
    mockAuth.mockResolvedValueOnce({ type: 'success', url: 'ghostaff://empresa/conexiones/banco?result=denied' });
    await render(<BanksScreen />);
    await openPicker('Conectar un banco');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('bank-pick-CaixaBank'));
    });
    expect(screen.getByText('Has cancelado la conexión con el banco.')).toBeTruthy();

    mockFinish.mockResolvedValueOnce('expired');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('bank-pick-CaixaBank'));
    });
    expect(screen.getByText('No se pudo conectar el banco. Inténtalo otra vez.')).toBeTruthy();

  });

  it('a finish that fails on the way back still reads the connections again: the bank may be connected', async () => {
    mockFinish.mockRejectedValueOnce(new EngineError('unreachable', 0, 'offline'));
    await render(<BanksScreen />);
    await openPicker('Conectar un banco');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('bank-pick-CaixaBank'));
    });
    expect(mockFinish).toHaveBeenCalled();
    expect(mockReload).toHaveBeenCalled();
  });

  it('closing the bank\'s page says nothing, as with any other account', async () => {
    mockAuth.mockResolvedValue({ type: 'cancel' });
    await render(<BanksScreen />);
    await openPicker('Conectar un banco');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('bank-pick-CaixaBank'));
    });
    expect(mockFinish).not.toHaveBeenCalled();
    expect(screen.queryByText('Has cancelado la conexión con el banco.')).toBeNull();
    expect(screen.queryByText('No se pudo conectar el banco. Inténtalo otra vez.')).toBeNull();
    expect(screen.getByTestId('bank-pick-CaixaBank')).toBeTruthy();
  });

  it('«Añadir conexión» opens this page for banco', async () => {
    await render(<AddConnection />);
    await act(async () => {
      await fireEvent.press(screen.getByTestId('connector-banco'));
    });
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/banco');
  });

  it('a space outside the preview reads that banks are not there yet', async () => {
    mockList.mockRejectedValue(new EngineError('not_in_preview', 403, 'not in preview'));
    await render(<BanksScreen />);
    await openPicker('Conectar un banco');
    await waitFor(() => expect(screen.getByText('Los bancos aún no están disponibles en este espacio.')).toBeTruthy());
  });
});

describe('the bank helpers', () => {
  it('puts CaixaBank, imagin and Revolut first when there, then the rest by name', () => {
    expect(banksInOrder(['Unicaja', 'Revolut', 'ING', 'Abanca'])).toEqual(['Revolut', 'Abanca', 'ING', 'Unicaja']);
  });

  it('finds a bank without caring for case or accents', () => {
    expect(matchBanks(['Banco Sabadell', 'Caja Rural'], 'SABADÉLL')).toEqual(['Banco Sabadell']);
    expect(matchBanks(['Banco Sabadell', 'Caja Rural'], '  ')).toEqual(['Banco Sabadell', 'Caja Rural']);
  });

  it('says when the permission ends, or ended', () => {
    const now = new Date('2026-12-11T10:00:00Z');
    expect(bankExpiry('2027-03-03T10:00:00Z', now)).toBe('Caduca el 3 de marzo');
    expect(bankExpiry('2026-12-01T10:00:00Z', now)).toBe('Caducó el 1 de diciembre');
    expect(bankExpiry(undefined, now)).toBeNull();
    expect(bankExpiry('not a date', now)).toBeNull();
  });
});
