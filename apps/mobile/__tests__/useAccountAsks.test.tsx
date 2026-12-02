import type { AccountAskPart } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { accountStates, useAccountAsks } from '@/lib/hooks/useAccountAsks';

// The card asking for a mailbox (mail-from-direccion.md, slice 1): a mailbox is a form, not a sign-in, so the
// card opens Conexiones › Correo; and a provider with several mailboxes works while one of them does.

const mockPush = jest.fn();
const mockConnect = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('@/lib/hooks/useConnections', () => ({ useConnections: () => ({ items: [], reload: jest.fn() }), useEngine: () => ({ url: 'http://engine', token: async () => 't' }) }));
jest.mock('@/lib/hooks/useAccountConnect', () => ({ useAccountConnect: () => ({ connect: (...a: unknown[]) => mockConnect(...a) }) }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({}, { real: ['EngineError'] }));

const ask = (connector: string): AccountAskPart => ({ type: 'account_ask', askId: 'k1', connector, name: connector, why: 'Para leer tu correo', need: 'connect', status: 'open' });

it("opens the mailbox's page instead of a sign-in", async () => {
  const { result } = await renderHook(() =>
    useAccountAsks({ orgId: 'o1', messages: [], agents: [], reloadAgents: async () => {}, owners: ['Ana'], isOwner: true, returnPath: '/chat/t1' }),
  );
  await act(async () => {
    expect(await result.current.act(ask('correo'))).toBeNull();
  });
  expect(mockPush).toHaveBeenCalledWith('/empresa/conexiones/correo');
  expect(mockConnect).not.toHaveBeenCalled();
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
