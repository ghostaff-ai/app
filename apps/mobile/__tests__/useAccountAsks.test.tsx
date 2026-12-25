import type { AccountAskPart, Agent, ChatMessage } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { accountStates, useAccountAsks } from '@/lib/hooks/useAccountAsks';

// The card asking for a mailbox (mail-from-direccion.md, slice 2): its own form connects the mailbox, then the
// agent that asked gets it and goes on; a password pasted in the chat goes to the newest open mailbox card.

const mockConnect = jest.fn();
const mockResume = jest.fn();
const mockSetAccounts = jest.fn();
const mockHistory = jest.fn(async (..._a: unknown[]): Promise<ChatMessage[]> => []);
let mockItems: Array<{ kind: string; provider: string; status: string }> = [];
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/hooks/useConnections', () => ({ useConnections: () => ({ items: mockItems, reload: jest.fn() }), useEngine: () => ({ url: 'http://engine', token: async () => 't' }) }));
jest.mock('@/lib/hooks/useAccountConnect', () => ({ useAccountConnect: () => ({ connect: (...a: unknown[]) => mockConnect(...a) }) }));
const mockBankConnect = jest.fn();
jest.mock('@/lib/hooks/useBankConnect', () => ({ useBankConnect: () => ({ connect: (...a: unknown[]) => mockBankConnect(...a) }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    { resumeAfterAccount: (...a: unknown[]) => mockResume(...a), setAgentAccounts: (...a: unknown[]) => mockSetAccounts(...a), listMessages: (...a: unknown[]) => mockHistory(...a) },
    { real: ['EngineError'] },
  ),
);

const ask = (connector: string, over: Partial<AccountAskPart> = {}): AccountAskPart => ({
  type: 'account_ask',
  askId: 'k1',
  connector,
  name: connector,
  why: 'Para leer tu correo',
  need: 'connect',
  status: 'open',
  ...over,
});
const messageWith = (...parts: AccountAskPart[]): ChatMessage => ({
  id: `m-${parts.map((p) => p.askId).join()}`,
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  authorName: 'Dirección',
  parts,
  state: 'done',
  steps: [],
  createdAt: '2026-12-09T10:00:00Z',
});
const agent = (accounts: string[] | null) => ({ id: 'a1', accounts }) as unknown as Agent;

const hook = async (messages: ChatMessage[], accounts: string[] | null = null, isOwner = true) => {
  const reloadAgents = jest.fn(async () => {});
  const r = await renderHook(() =>
    useAccountAsks({ orgId: 'o1', messages, agents: [agent(accounts)], reloadAgents, owners: ['Ana'], isOwner, returnPath: '/chat/a1' }),
  );
  return { ...r, reloadAgents };
};

beforeEach(() => {
  jest.clearAllMocks();
  mockItems = [];
});

it('a mailbox connected in the card: the agent goes on, with no sign-in', async () => {
  const { result } = await hook([messageWith(ask('correo'))]);
  await act(async () => {
    expect(await result.current.accountIn(ask('correo'))).toBeNull();
  });
  expect(mockResume).toHaveBeenCalledWith(expect.anything(), 't1', 'k1');
  expect(mockSetAccounts).not.toHaveBeenCalled();
  expect(mockConnect).not.toHaveBeenCalled();
});

it('an agent that reads only some accounts is given the mailboxes before it goes on', async () => {
  const { result, reloadAgents } = await hook([messageWith(ask('correo'))], ['google']);
  await act(async () => {
    await result.current.accountIn(ask('correo'));
  });
  expect(mockSetAccounts).toHaveBeenCalledWith(expect.anything(), 'a1', ['google', 'correo']);
  expect(reloadAgents).toHaveBeenCalled();
  expect(mockResume).toHaveBeenCalled();
});

it('a bank picked in the card signs in there, coming back to this chat', async () => {
  const { result } = await hook([messageWith(ask('banco'))]);
  mockBankConnect.mockResolvedValueOnce('ok');
  await act(async () => {
    expect(await result.current.connectBank('CaixaBank')).toEqual({ text: expect.stringMatching(/^Conectado\./), ok: true });
  });
  expect(mockBankConnect).toHaveBeenCalledWith('CaixaBank', '/chat/a1');
  mockBankConnect.mockResolvedValueOnce('denied');
  await act(async () => {
    expect(await result.current.connectBank('CaixaBank')).toEqual({ text: 'Has cancelado la conexión con el banco.', ok: false });
  });
  mockBankConnect.mockResolvedValueOnce(null);
  await act(async () => {
    expect(await result.current.connectBank('CaixaBank')).toBeNull();
  });
  mockBankConnect.mockRejectedValueOnce(new (jest.requireActual('@ghostaff/shared/services').EngineError)('not_in_preview', 403, 'x'));
  await act(async () => {
    expect(await result.current.connectBank('CaixaBank')).toEqual({ text: 'Los bancos aún no están disponibles en este espacio.', ok: false });
  });
});

it('a bank connected in the card is given to an agent on «every account» before it goes on', async () => {
  mockItems = [{ kind: 'account', provider: 'google', status: 'ok' }];
  const { result, reloadAgents } = await hook([messageWith(ask('banco'))], null);
  await act(async () => {
    expect(await result.current.accountIn(ask('banco'))).toBeNull();
  });
  expect(mockSetAccounts).toHaveBeenCalledWith(expect.anything(), 'a1', ['google', 'banco']);
  expect(reloadAgents).toHaveBeenCalled();
  expect(mockResume).toHaveBeenCalledWith(expect.anything(), 't1', 'k1');
});

it('a pasted password goes to the newest open mailbox card, for an owner only', async () => {
  const messages = [messageWith(ask('correo', { askId: 'old' })), messageWith(ask('notion', { askId: 'n1' }), ask('correo', { askId: 'new', another: true }))];
  const { result } = await hook(messages);
  await act(async () => {
    expect(await result.current.offerPassword('qwrtzxcvbnmkplkj')).toBe(true);
  });
  expect(result.current.offered('new')).toBe('qwrtzxcvbnmkplkj');
  expect(result.current.offered('old')).toBeUndefined();

  const member = await hook(messages, null, false);
  expect(await member.result.current.offerPassword('qwrtzxcvbnmkplkj')).toBe(false);
  const none = await hook([messageWith(ask('notion', { askId: 'n1' }))]);
  expect(await none.result.current.offerPassword('qwrtzxcvbnmkplkj')).toBe(false);
});

it('and to one further back than the messages the chat has loaded', async () => {
  mockHistory.mockResolvedValueOnce([messageWith(ask('correo', { askId: 'far' })), messageWith(ask('notion', { askId: 'n1' }))]);
  const { result } = await hook([messageWith(ask('notion', { askId: 'n1' }))]);
  await act(async () => {
    expect(await result.current.offerPassword('qwrtzxcvbnmkplkj')).toBe(true);
  });
  expect(mockHistory).toHaveBeenCalledWith(expect.anything(), 't1', 300);
  expect(result.current.offered('far')).toBe('qwrtzxcvbnmkplkj');
});

it('with a mailbox working, a card asking for another never goes on by itself; the first one does', async () => {
  mockItems = [{ kind: 'account', provider: 'correo', status: 'ok' }];
  await hook([messageWith(ask('correo', { another: true }))]);
  expect(mockResume).not.toHaveBeenCalled();
  await hook([messageWith(ask('correo'))]);
  expect(mockResume).toHaveBeenCalledWith(expect.anything(), 't1', 'k1');
});

it('counts a provider working while any of its accounts does', () => {
  const states = accountStates([
    { kind: 'account', provider: 'correo', status: 'failing' },
    { kind: 'account', provider: 'correo', status: 'ok' },
    { kind: 'account', provider: 'google', status: 'failing' },
    { kind: 'ai', provider: 'claude', status: 'ok' },
  ]);
  expect([...states]).toEqual([
    ['correo', 'ok'],
    ['google', 'failing'],
  ]);
});

it('giving a bank to an agent on «every account» makes its list explicit, with what it already used', async () => {
  mockItems = [
    { kind: 'account', provider: 'google', status: 'ok' },
    { kind: 'account', provider: 'banco', status: 'ok' },
  ];
  const a = ask('banco', { need: 'grant' });
  const { result } = await hook([messageWith(a)], null);
  await act(async () => {
    await result.current.act(a);
  });
  expect(mockSetAccounts).toHaveBeenCalledWith(expect.anything(), 'a1', ['google', 'banco']);
});

it('giving a default connector to an agent on «every account» leaves it on every account', async () => {
  mockItems = [{ kind: 'account', provider: 'google', status: 'ok' }];
  const a = ask('google', { need: 'grant' });
  const { result } = await hook([messageWith(a)], null);
  await act(async () => {
    await result.current.act(a);
  });
  expect(mockSetAccounts).toHaveBeenCalledWith(expect.anything(), 'a1', null);
});
