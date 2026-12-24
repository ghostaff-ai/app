import type { AccountAskPart, ChatMessage } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccountAskCard } from '@/components/chat/AccountAskCard';
import { type AskControls, asksToResume } from '@/lib/hooks/useAccountAsks';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ success: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
const mockFind = jest.fn();
const mockConnectMailbox = jest.fn();
const mockListBanks = jest.fn();
// One engine for every render, as the real hook's memo gives: the bank picker reads the banks once per engine.
const mockEngine = { url: 'http://engine', token: async () => 't' };
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      findMailServer: (...a: unknown[]) => mockFind(...a),
      connectMailbox: (...a: unknown[]) => mockConnectMailbox(...a),
      listBanks: (...a: unknown[]) => mockListBanks(...a),
    },
    { real: ['EngineError'] },
  ),
);

const ask: AccountAskPart = {
  type: 'account_ask',
  askId: 'k1',
  connector: 'notion',
  name: 'Notion',
  why: 'Para leer tus notas de la reunión',
  need: 'connect',
  status: 'open',
};

const controls = (over: Partial<AskControls> = {}): AskControls => ({
  canConnect: true,
  orgId: 'o1',
  owners: ['Ana'],
  requested: () => false,
  resuming: () => false,
  act: jest.fn(async () => null),
  accountIn: jest.fn(async () => null),
  connectBank: jest.fn(async () => ({ text: 'Conectado.', ok: true })),
  offered: () => undefined,
  offerPassword: async () => false,
  ...over,
});

describe('an agent asking for an account in the chat', () => {
  it('an owner sees what it needs and why, and connects it from the card', async () => {
    const c = controls();
    await render(<AccountAskCard ask={ask} controls={c} />);
    expect(screen.getByText('Necesito acceso a Notion')).toBeTruthy();
    expect(screen.getByText('Para leer tus notas de la reunión')).toBeTruthy();
    await fireEvent.press(screen.getByText('Conectar Notion'));
    await waitFor(() => expect(c.act).toHaveBeenCalledWith(ask));
  });

  it('a member reads who can connect it, with no button', async () => {
    await render(<AccountAskCard ask={ask} controls={controls({ canConnect: false, owners: ['Ana', 'Jaime'] })} />);
    expect(screen.queryByText('Conectar Notion')).toBeNull();
    expect(screen.getByText('Lo conecta quien es propietario: Ana, Jaime.')).toBeTruthy();
  });

  it('says what went wrong next to the button', async () => {
    await render(<AccountAskCard ask={ask} controls={controls({ act: async () => 'No has dado permiso, así que no hemos conectado nada.' })} />);
    await fireEvent.press(screen.getByText('Conectar Notion'));
    expect(await screen.findByText('No has dado permiso, así que no hemos conectado nada.')).toBeTruthy();
  });

  it('an account it lost, and one it was not given, each with its own button', async () => {
    const { rerender } = await render(<AccountAskCard ask={{ ...ask, need: 'reconnect' }} controls={controls()} />);
    expect(screen.getByText('Notion ya no me da acceso')).toBeTruthy();
    expect(screen.getByText('Volver a conectar')).toBeTruthy();
    await rerender(<AccountAskCard ask={{ ...ask, need: 'grant' }} controls={controls()} />);
    expect(screen.getByText('Notion está conectada, pero no la tengo')).toBeTruthy();
    expect(screen.getByText('Darle acceso')).toBeTruthy();
  });

  it('an app we lack can be asked for by anyone, once', async () => {
    const lacking: AccountAskPart = { ...ask, connector: undefined, name: 'Gmail', need: 'unsupported' };
    const { rerender } = await render(<AccountAskCard ask={lacking} controls={controls({ canConnect: false })} />);
    expect(screen.getByText('Todavía no podemos conectar Gmail')).toBeTruthy();
    expect(screen.getByText('Pedirlo')).toBeTruthy();
    await rerender(<AccountAskCard ask={lacking} controls={controls({ canConnect: false, requested: () => true })} />);
    expect(screen.queryByText('Pedirlo')).toBeNull();
    expect(screen.getByText(/^Pedido\./)).toBeTruthy();
  });

  it('once done, says who connected it, with no button', async () => {
    await render(<AccountAskCard ask={{ ...ask, status: 'done', doneBy: 'Ana' }} controls={controls()} />);
    expect(screen.getByText('Conectada por Ana')).toBeTruthy();
    expect(screen.queryByText('Conectar Notion')).toBeNull();
  });

  it('no button while the agent is still writing that message', async () => {
    await render(<AccountAskCard ask={ask} controls={controls()} writing />);
    expect(screen.queryByText('Conectar Notion')).toBeNull();
  });
});

describe('an agent asking for a mailbox (mail-from-direccion.md)', () => {
  const mail: AccountAskPart = { ...ask, connector: 'correo', name: 'Correo', why: 'Para leer tu correo' };
  beforeEach(() => {
    jest.clearAllMocks();
    mockFind.mockResolvedValue({ result: 'found', server: { host: 'imap.gmail.com', port: 993, user: 'ana@gmail.com', provider: 'gmail' } });
    mockConnectMailbox.mockImplementation(async (_e: unknown, i: { address: string }) => ({ id: 'mb1', address: i.address }));
  });

  it('connects it in the card: address, the provider\'s steps, the password, and the agent goes on', async () => {
    const c = controls();
    await render(<AccountAskCard ask={mail} controls={c} />);
    await fireEvent.press(screen.getByText('Conectar tu correo'));
    await fireEvent.changeText(screen.getByTestId('mail-address'), 'ana@gmail.com');
    await fireEvent.press(screen.getByTestId('mail-next'));
    expect(await screen.findByText(/Google no deja usar tu contraseña normal/)).toBeTruthy();
    expect(screen.getByText('Crear la contraseña de aplicación')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('mail-password'), 'qwrt zxcv bnmk plkj');
    await fireEvent.press(screen.getByTestId('mail-connect'));
    await waitFor(() => expect(c.accountIn).toHaveBeenCalledWith(mail));
    expect(mockConnectMailbox).toHaveBeenCalledWith(expect.anything(), { orgId: 'o1', address: 'ana@gmail.com', password: 'qwrt zxcv bnmk plkj' });
    expect(c.act).not.toHaveBeenCalled();
    expect(screen.queryByTestId('mail-address')).toBeNull();
  });

  it('connected but the agent was busy: the button lets it go on, without the form again', async () => {
    const accountIn = jest.fn().mockResolvedValueOnce('Está contestando otra cosa. Vuelve a pulsar cuando acabe.').mockResolvedValueOnce(null);
    await render(<AccountAskCard ask={mail} controls={controls({ accountIn })} />);
    await fireEvent.press(screen.getByText('Conectar tu correo'));
    await fireEvent.changeText(screen.getByTestId('mail-address'), 'ana@gmail.com');
    await fireEvent.press(screen.getByTestId('mail-next'));
    await fireEvent.changeText(await screen.findByTestId('mail-password'), 'qwrt zxcv bnmk plkj');
    await fireEvent.press(screen.getByTestId('mail-connect'));
    expect(await screen.findByText('Está contestando otra cosa. Vuelve a pulsar cuando acabe.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Seguir'));
    await waitFor(() => expect(accountIn).toHaveBeenCalledTimes(2));
    expect(mockConnectMailbox).toHaveBeenCalledTimes(1);
  });

  it('a password pasted in the chat opens the form with it in the secure field', async () => {
    await render(<AccountAskCard ask={mail} controls={controls({ offered: () => 'qwrtzxcvbnmkplkj' })} />);
    await fireEvent.changeText(screen.getByTestId('mail-address'), 'ana@gmail.com');
    await fireEvent.press(screen.getByTestId('mail-next'));
    expect((await screen.findByTestId('mail-password')).props.value).toBe('qwrtzxcvbnmkplkj');
  });

  it('another mailbox, and a member who only reads who connects it', async () => {
    const { rerender } = await render(<AccountAskCard ask={{ ...mail, another: true }} controls={controls()} />);
    expect(screen.getAllByText('Conectar otro buzón')).toHaveLength(2);
    await rerender(<AccountAskCard ask={mail} controls={controls({ canConnect: false })} />);
    expect(screen.queryByText('Conectar tu correo')).toBeNull();
    expect(screen.queryByTestId('mail-address')).toBeNull();
  });
});

describe('an agent asking for a bank (personal-finance.md)', () => {
  const banco: AccountAskPart = { ...ask, connector: 'banco', name: 'Banco', why: 'Para ver tus movimientos' };
  beforeEach(() => {
    jest.clearAllMocks();
    mockListBanks.mockResolvedValue(['BBVA', 'Revolut', 'CaixaBank']);
  });

  it('opens the bank picker in the card, signs in at the bank picked, and the agent goes on', async () => {
    const c = controls();
    await render(<AccountAskCard ask={banco} controls={c} />);
    await fireEvent.press(screen.getByText('Conectar tu banco'));
    expect(await screen.findByTestId('bank-pick-CaixaBank')).toBeTruthy();
    expect(screen.getByLabelText('Buscar tu banco')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('bank-pick-CaixaBank'));
    await waitFor(() => expect(c.accountIn).toHaveBeenCalledWith(banco));
    expect(c.connectBank).toHaveBeenCalledWith('CaixaBank');
    expect(c.act).not.toHaveBeenCalled();
    expect(screen.queryByTestId('bank-pick-CaixaBank')).toBeNull();
  });

  it('a bank that did not connect says why, and the agent waits', async () => {
    const c = controls({ connectBank: jest.fn(async () => ({ text: 'Has cancelado la conexión con el banco.', ok: false })) });
    await render(<AccountAskCard ask={{ ...banco, need: 'reconnect' }} controls={c} />);
    await fireEvent.press(screen.getByText('Volver a conectar tu banco'));
    await fireEvent.press(await screen.findByTestId('bank-pick-Revolut'));
    expect(await screen.findByText('Has cancelado la conexión con el banco.')).toBeTruthy();
    expect(c.accountIn).not.toHaveBeenCalled();
  });

  it('closing the bank\'s page says nothing, and a failure after connecting says to try again', async () => {
    const closed = controls({ connectBank: jest.fn(async () => null) });
    const { rerender } = await render(<AccountAskCard ask={banco} controls={closed} />);
    await fireEvent.press(screen.getByText('Conectar tu banco'));
    await fireEvent.press(await screen.findByTestId('bank-pick-CaixaBank'));
    await waitFor(() => expect(closed.connectBank).toHaveBeenCalled());
    expect(closed.accountIn).not.toHaveBeenCalled();
    expect(screen.getByTestId('bank-pick-CaixaBank')).toBeTruthy();

    const broken = controls({ accountIn: jest.fn(async () => Promise.reject(new Error('down'))) });
    await rerender(<AccountAskCard ask={banco} controls={broken} />);
    await fireEvent.press(screen.getByTestId('bank-pick-CaixaBank'));
    expect(await screen.findByText('No se ha podido. Inténtalo otra vez.')).toBeTruthy();
  });

  it('another bank, or one whose consent is over: the card says so and opens the picker, never «otro buzón»', async () => {
    const c = controls();
    const another = { ...banco, another: true };
    await render(<AccountAskCard ask={another} controls={c} />);
    expect(screen.getByText('Conectar otro banco o renovar uno')).toBeTruthy();
    expect(screen.queryByText('Conectar otro buzón')).toBeNull();
    await fireEvent.press(screen.getByText('Elegir el banco'));
    await fireEvent.press(await screen.findByTestId('bank-pick-CaixaBank'));
    await waitFor(() => expect(c.accountIn).toHaveBeenCalledWith(another));
  });

  it('a bank connected but not given to the agent is given with one press, no picker', async () => {
    const c = controls();
    await render(<AccountAskCard ask={{ ...banco, need: 'grant' }} controls={c} />);
    await fireEvent.press(screen.getByText('Darle acceso'));
    await waitFor(() => expect(c.act).toHaveBeenCalled());
    expect(mockListBanks).not.toHaveBeenCalled();
  });
});

describe('when the agent goes on by itself', () => {
  let n = 0;
  const message = (over: Partial<ChatMessage>): ChatMessage => ({
    id: `m${++n}`,
    threadId: 't1',
    authorKind: 'agent',
    authorUserId: null,
    authorAgentId: 'a1',
    authorName: 'Redes',
    parts: [],
    state: 'done',
    steps: [],
    createdAt: '2026-11-23T10:00:00Z',
    ...over,
  });
  const withAsk = (a: AccountAskPart, over: Partial<ChatMessage> = {}) => message({ parts: [{ type: 'text', text: 'Necesito Notion.' }, a], ...over });
  const always = () => true;

  it('the open card of the agent\'s latest message, once the account is there', () => {
    expect(asksToResume([withAsk(ask)], always)).toEqual([{ threadId: 't1', askId: 'k1' }]);
    expect(asksToResume([withAsk(ask)], () => false)).toEqual([]);
  });

  it('not an older card, a done one, an app we lack, or a message still being written', () => {
    expect(asksToResume([withAsk(ask), message({ parts: [{ type: 'text', text: 'Otra cosa.' }] })], always)).toEqual([]);
    expect(asksToResume([withAsk({ ...ask, status: 'done' })], always)).toEqual([]);
    expect(asksToResume([withAsk({ ...ask, need: 'unsupported', connector: undefined })], always)).toEqual([]);
    expect(asksToResume([withAsk(ask, { state: 'working' })], always)).toEqual([]);
  });

  it('still the agent\'s latest message when the person wrote after it', () => {
    const person = message({ authorKind: 'person', authorAgentId: null, authorUserId: 'u1', authorName: 'Ana', parts: [{ type: 'text', text: 'Vale, ahora lo conecto' }] });
    expect(asksToResume([withAsk(ask), person], always)).toEqual([{ threadId: 't1', askId: 'k1' }]);
  });
});
