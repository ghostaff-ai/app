import type { AccountAskPart, Connection } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import AddConnection from '@/app/(app)/(tabs)/empresa/conexiones/anadir';
import TradeRepublicScreen from '@/app/(app)/(tabs)/empresa/conexiones/traderepublic';
import { AccountAskCard } from '@/components/chat/AccountAskCard';
import { TradeRepublicForm } from '@/components/connections/TradeRepublicForm';
import type { AskControls } from '@/lib/hooks/useAccountAsks';
import { e164Phone } from '@/lib/investments';

// Trade Republic (docs/plans/ongoing/personal-finance.md): the phone and the 4-digit PIN go to the engine once, then
// the person approves the access in Trade Republic's app while we ask every 3 s, for up to 2 minutes.

let mockRole: 'owner' | 'member';
let mockItems: Connection[];
const mockConnect = jest.fn();
const mockConfirm = jest.fn();
const mockRelogin = jest.fn();
const mockDisconnect = jest.fn();
const mockReload = jest.fn(async () => {});
const mockPush = jest.fn();
const mockEngine = { url: 'http://engine', token: async () => 't' };

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ success: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: (...a: unknown[]) => mockPush(...a) }, Stack: { Screen: () => null } }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole, previewConnectors: ['traderepublic'] } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({
  useConnections: () => ({ items: mockItems, reload: mockReload }),
  useEngine: () => mockEngine,
  reloadConnections: () => mockReload(),
}));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      connectLogin: (...a: unknown[]) => mockConnect(...a),
      confirmLogin: (...a: unknown[]) => mockConfirm(...a),
      reloginLogin: (...a: unknown[]) => mockRelogin(...a),
      disconnectLogin: (...a: unknown[]) => mockDisconnect(...a),
      listConnectorRequests: async () => [],
    },
    { real: ['EngineError'] },
  ),
);

const broker = (status: 'ok' | 'failing'): Connection =>
  ({
    id: 'tr1',
    orgId: 'o1',
    kind: 'account',
    provider: 'traderepublic',
    method: 'login',
    hint: 'Trade Republic',
    settings: {},
    status,
    connectedByName: 'Jaime',
    updatedAt: '2026-12-01T10:00:00Z',
  }) as unknown as Connection;

const WAITING = 'Abre la app de Trade Republic y aprueba el acceso';

/** Lets the next poll run, and what it answered reach the screen. */
const poll = async () => {
  await act(async () => {
    jest.advanceTimersByTime(3000);
  });
};

async function signIn(phone = '600 11 22 33', pin = '1234') {
  await fireEvent.changeText(screen.getByLabelText('Teléfono'), `+34 ${phone}`);
  await fireEvent.changeText(screen.getByLabelText('PIN'), pin);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('tr-connect'));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockRole = 'owner';
  mockItems = [];
  mockConnect.mockResolvedValue({ pendingId: 'p1' });
  mockRelogin.mockResolvedValue({ pendingId: 'p2' });
  mockConfirm.mockResolvedValue('waiting');
});
afterEach(() => jest.useRealTimers());

describe('the Trade Republic form', () => {
  it('asks for the phone with +34 already there and a secure 4-digit PIN', async () => {
    await render(<TradeRepublicForm orgId="o1" onConnected={jest.fn()} />);
    expect(screen.getByLabelText('Teléfono').props.value).toBe('+34 ');
    const pin = screen.getByLabelText('PIN');
    expect(pin.props.secureTextEntry).toBe(true);
    expect(pin.props.maxLength).toBe(4);
    await fireEvent.changeText(pin, '12a');
    expect(screen.getByLabelText('PIN').props.value).toBe('12');
    expect(screen.getByTestId('tr-connect')).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Teléfono'), '+34 600 11 22 33');
    await fireEvent.changeText(screen.getByLabelText('PIN'), '1234');
    expect(screen.getByTestId('tr-connect')).not.toBeDisabled();
  });

  it('sends the phone in E.164 and the PIN, forgets the PIN, and waits for the approval in the app', async () => {
    const onConnected = jest.fn(async () => {});
    await render(<TradeRepublicForm orgId="o1" onConnected={onConnected} />);
    await signIn();
    expect(mockConnect).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', provider: 'traderepublic', phone: '+34600112233', pin: '1234' });
    expect(screen.getByText(WAITING)).toBeTruthy();
    expect(screen.queryByLabelText('PIN')).toBeNull();

    await poll();
    expect(mockConfirm).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', provider: 'traderepublic', pendingId: 'p1' });
    expect(onConnected).not.toHaveBeenCalled();
    mockConfirm.mockResolvedValueOnce('ok');
    await poll();
    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(mockReload).toHaveBeenCalled();
  });

  it('gives up after 2 minutes: «No lo aprobaste a tiempo.» and a way to try again, with the PIN to type again', async () => {
    const onConnected = jest.fn();
    await render(<TradeRepublicForm orgId="o1" onConnected={onConnected} />);
    await signIn();
    for (let i = 0; i < 40; i++) await poll();
    expect(mockConfirm).toHaveBeenCalledTimes(40);
    expect(screen.getByText('No lo aprobaste a tiempo.')).toBeTruthy();
    await poll();
    expect(mockConfirm).toHaveBeenCalledTimes(40);
    await fireEvent.press(screen.getByText('Volver a intentarlo'));
    expect(screen.getByLabelText('PIN').props.value).toBe('');
    expect(screen.getByLabelText('Teléfono').props.value).toBe('+34 600 11 22 33');
    expect(onConnected).not.toHaveBeenCalled();
  });

  it('a sign-in Trade Republic let expire says so at once', async () => {
    await render(<TradeRepublicForm orgId="o1" onConnected={jest.fn()} />);
    await signIn();
    mockConfirm.mockResolvedValueOnce('expired');
    await poll();
    expect(screen.getByText('No lo aprobaste a tiempo.')).toBeTruthy();
    expect(screen.getByText('Volver a intentarlo')).toBeTruthy();
  });

  it('stops asking once it is gone', async () => {
    const { unmount } = await render(<TradeRepublicForm orgId="o1" onConnected={jest.fn()} />);
    await signIn();
    await poll();
    await act(async () => {
      unmount();
    });
    await poll();
    await poll();
    expect(mockConfirm).toHaveBeenCalledTimes(1);
  });

  it('a space outside the preview reads that it is not there yet; anything else, to try again', async () => {
    mockConnect.mockRejectedValueOnce(new EngineError('not_in_preview', 403, 'not in preview'));
    await render(<TradeRepublicForm orgId="o1" onConnected={jest.fn()} />);
    await signIn();
    expect(screen.getByText('Trade Republic aún no está disponible en este espacio.')).toBeTruthy();
    expect(screen.getByLabelText('PIN').props.value).toBe('');

    mockConnect.mockRejectedValueOnce(new EngineError('failed', 500, 'down'));
    await signIn();
    expect(screen.getByText('No se ha podido. Inténtalo otra vez.')).toBeTruthy();
  });

  it('a poll that fails on the way (Trade Republic or the network down) keeps waiting', async () => {
    const onConnected = jest.fn(async () => {});
    await render(<TradeRepublicForm orgId="o1" onConnected={onConnected} />);
    await signIn();
    mockConfirm
      .mockRejectedValueOnce(new EngineError('provider_unavailable', 502, 'down'))
      .mockRejectedValueOnce(new EngineError('unreachable', 0, 'offline'))
      .mockRejectedValueOnce(new EngineError('timeout', 0, 'slow'))
      .mockResolvedValueOnce('ok');
    for (let i = 0; i < 3; i++) await poll();
    expect(screen.getByText(WAITING)).toBeTruthy();
    expect(screen.queryByText('No se ha podido. Inténtalo otra vez.')).toBeNull();
    await poll();
    expect(onConnected).toHaveBeenCalledTimes(1);
  });

  it('failing on the way until the 2 minutes are up says it was not approved in time', async () => {
    await render(<TradeRepublicForm orgId="o1" onConnected={jest.fn()} />);
    await signIn();
    mockConfirm.mockRejectedValue(new EngineError('provider_unavailable', 502, 'down'));
    for (let i = 0; i < 39; i++) await poll();
    expect(screen.getByText(WAITING)).toBeTruthy();
    await poll();
    expect(screen.getByText('No lo aprobaste a tiempo.')).toBeTruthy();
    expect(screen.getByText('Volver a intentarlo')).toBeTruthy();
  });

  it('a sign-in the engine no longer knows (404) counts as expired', async () => {
    await render(<TradeRepublicForm orgId="o1" onConnected={jest.fn()} />);
    await signIn();
    mockConfirm.mockRejectedValueOnce(new EngineError('not_found', 404, 'unknown pending login'));
    await poll();
    expect(screen.getByText('No lo aprobaste a tiempo.')).toBeTruthy();
    await poll();
    expect(mockConfirm).toHaveBeenCalledTimes(1);
  });

  it('the 2 minutes are by the clock: slow answers do not stretch them', async () => {
    await render(<TradeRepublicForm orgId="o1" onConnected={jest.fn()} />);
    await signIn();
    // Each answer takes 10 s: counting polls, 40 of them would wait over 8 minutes.
    mockConfirm.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve('waiting'), 10_000)));
    const second = async () => {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    };
    for (let i = 0; i < 115; i++) await second();
    expect(screen.getByText(WAITING)).toBeTruthy();
    for (let i = 0; i < 20; i++) await second();
    expect(screen.getByText('No lo aprobaste a tiempo.')).toBeTruthy();
    expect(mockConfirm.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it('approved, but reading it back fails: says so, and trying again finishes without signing in again', async () => {
    const onConnected = jest.fn(async () => {});
    await render(<TradeRepublicForm orgId="o1" onConnected={onConnected} />);
    await signIn();
    mockReload.mockRejectedValueOnce(new Error('offline'));
    mockConfirm.mockResolvedValueOnce('ok');
    await poll();
    expect(screen.getByText('No se ha podido. Inténtalo otra vez.')).toBeTruthy();
    expect(onConnected).not.toHaveBeenCalled();
    await act(async () => {
      await fireEvent.press(screen.getByText('Volver a intentarlo'));
    });
    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('No se ha podido. Inténtalo otra vez.')).toBeNull();
  });

  it('approved, but handing it over fails: says so instead of an unhandled error', async () => {
    const onConnected = jest.fn(async () => Promise.reject(new Error('down')));
    await render(<TradeRepublicForm orgId="o1" onConnected={onConnected} />);
    await signIn();
    mockConfirm.mockResolvedValueOnce('ok');
    await poll();
    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(screen.getByText('No se ha podido. Inténtalo otra vez.')).toBeTruthy();
  });

  it('signing in again starts once, however often it is drawn again', async () => {
    const { rerender } = await render(<TradeRepublicForm orgId="o1" relogin onConnected={jest.fn()} />);
    await act(async () => {});
    await rerender(<TradeRepublicForm orgId="o1" relogin onConnected={jest.fn()} />);
    await rerender(<TradeRepublicForm orgId="o1" relogin onConnected={jest.fn()} />);
    await act(async () => {});
    expect(mockRelogin).toHaveBeenCalledTimes(1);
  });

  it('signing in again only waits for the approval, with what the engine keeps', async () => {
    const onConnected = jest.fn(async () => {});
    await render(<TradeRepublicForm orgId="o1" relogin onConnected={onConnected} />);
    await act(async () => {});
    expect(mockRelogin).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', provider: 'traderepublic' });
    expect(screen.queryByLabelText('PIN')).toBeNull();
    expect(screen.getByText(WAITING)).toBeTruthy();
    mockConfirm.mockResolvedValueOnce('ok');
    await poll();
    expect(mockConfirm).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', provider: 'traderepublic', pendingId: 'p2' });
    expect(onConnected).toHaveBeenCalled();
  });
});

describe('phones in E.164', () => {
  it('without spaces, with +34 for a Spanish number typed without it', () => {
    expect(e164Phone('+34 600 11 22 33')).toBe('+34600112233');
    expect(e164Phone('600112233')).toBe('+34600112233');
    expect(e164Phone('0049 151 2345 6789')).toBe('+4915123456789');
    expect(e164Phone('+34 ')).toBeNull();
    expect(e164Phone('hola')).toBeNull();
  });
});

describe('Conexiones › Trade Republic', () => {
  it('connected: «Conectado», and «Quitar» asks first', async () => {
    mockItems = [broker('ok')];
    await render(<TradeRepublicScreen />);
    expect(screen.getByText('Conectado')).toBeTruthy();
    expect(screen.queryByLabelText('PIN')).toBeNull();
    await fireEvent.press(screen.getByText('Quitar Trade Republic'));
    expect(mockDisconnect).not.toHaveBeenCalled();
    await act(async () => {
      await fireEvent.press(screen.getByText('Quitar'));
    });
    expect(mockDisconnect).toHaveBeenCalledWith(mockEngine, 'o1', 'traderepublic');
    expect(mockReload).toHaveBeenCalled();
  });

  it('failing: asks to approve again, and «Volver a conectar» goes straight to waiting for it', async () => {
    mockItems = [broker('failing')];
    await render(<TradeRepublicScreen />);
    expect(screen.getByText('Trade Republic pide aprobar el acceso otra vez.')).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByText('Volver a conectar'));
    });
    expect(mockRelogin).toHaveBeenCalledWith(mockEngine, { orgId: 'o1', provider: 'traderepublic' });
    expect(screen.getByText(WAITING)).toBeTruthy();
    expect(screen.queryByLabelText('PIN')).toBeNull();
  });

  it('not connected: the form, for an owner only', async () => {
    const { rerender } = await render(<TradeRepublicScreen />);
    expect(screen.getByLabelText('PIN')).toBeTruthy();
    mockRole = 'member';
    await rerender(<TradeRepublicScreen />);
    expect(screen.queryByLabelText('PIN')).toBeNull();
    expect(screen.getByText(/Solo quien es propietario/)).toBeTruthy();
  });

  it('«Añadir conexión» opens this page for Trade Republic', async () => {
    await render(<AddConnection />);
    await act(async () => {
      await fireEvent.press(screen.getByTestId('connector-traderepublic'));
    });
    expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/traderepublic');
  });
});

describe('an agent asking for Trade Republic in the chat', () => {
  const ask: AccountAskPart = { type: 'account_ask', askId: 'k1', connector: 'traderepublic', name: 'Trade Republic', why: 'Para ver tu cartera', need: 'connect', status: 'open' };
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

  it('connects it in the card, and once approved gives it to the agent, which goes on', async () => {
    const c = controls();
    await render(<AccountAskCard ask={ask} controls={c} />);
    await fireEvent.press(screen.getByText('Conectar Trade Republic'));
    await signIn();
    expect(screen.getByText(WAITING)).toBeTruthy();
    mockConfirm.mockResolvedValueOnce('ok');
    await poll();
    expect(c.accountIn).toHaveBeenCalledWith(ask);
    expect(c.act).not.toHaveBeenCalled();
  });

  it('a sign-in under way stays in the card even if the card stops offering it', async () => {
    const c = controls();
    const { rerender } = await render(<AccountAskCard ask={ask} controls={c} />);
    await fireEvent.press(screen.getByText('Conectar Trade Republic'));
    await signIn();
    await rerender(<AccountAskCard ask={ask} controls={{ ...c, resuming: () => true }} />);
    expect(screen.getByText(WAITING)).toBeTruthy();
    mockConfirm.mockResolvedValueOnce('ok');
    await poll();
    expect(c.accountIn).toHaveBeenCalledWith(ask);
  });

  it('one that stopped answering only asks to approve it again', async () => {
    const c = controls();
    const lost = { ...ask, need: 'reconnect' as const };
    await render(<AccountAskCard ask={lost} controls={c} />);
    await act(async () => {
      await fireEvent.press(screen.getByText('Volver a conectar'));
    });
    expect(mockRelogin).toHaveBeenCalled();
    expect(screen.queryByLabelText('PIN')).toBeNull();
    mockConfirm.mockResolvedValueOnce('ok');
    await poll();
    expect(c.accountIn).toHaveBeenCalledWith(lost);
  });
});
