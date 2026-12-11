import type { Agent, Connection, OrgSecret } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Herramientas from '@/app/(app)/herramientas/[id]';

// Which accounts one agent may use: a provider with several accounts (an organisation's mailboxes) is one
// switch, given or not as a whole (mail-from-direccion.md, slice 1).

const mockSetAccounts = jest.fn();
const mockSetKeys = jest.fn();
let mockAgent: Partial<Agent>;
const mockGetAgent = jest.fn(async () => mockAgent as Agent);
const key = (name: string, label: string, stored = true) =>
  ({ id: name, orgId: 'o1', name, label, maker: null, storedByName: stored ? 'Ana' : null, storedAt: stored ? 'x' : null, status: 'ok', lastUsedAt: null, pendingByName: stored ? null : 'Bea', pendingAt: stored ? null : 'x' }) as OrgSecret;
const mockKeys = [key('elevenlabs', 'ElevenLabs'), key('correo-gmail', 'Gmail de la tienda'), key('meta-token', 'Meta', false)];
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
jest.mock('@/lib/hooks/useOrgSecrets', () => ({
  useOrgSecrets: (orgId: string | null) => ({ items: orgId ? mockKeys : [], loaded: !!orgId, error: null, reload: jest.fn() }),
}));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getAgent: () => mockGetAgent(),
    setAgentAccounts: (...a: unknown[]) => mockSetAccounts(...a),
    setAgentKeys: (...a: unknown[]) => mockSetKeys(...a),
  }),
);

beforeEach(() => {
  mockAgent = { id: 'a1', orgId: 'o1', name: 'Dirección', accounts: null, runner: 'chat', isMain: false, secrets: {} };
  mockSetKeys.mockReset();
});

it('shows each provider once, with all its accounts, and gives or takes them together', async () => {
  await render(<Herramientas />);
  expect(screen.getAllByText('Correo')).toHaveLength(1);
  expect(screen.getByText('jaime@gmail.com, info@tienda.es')).toBeOnTheScreen();
  await act(async () => {
    await fireEvent(screen.getByLabelText('Dirección usa Correo'), 'valueChange', false);
  });
  expect(mockSetAccounts).toHaveBeenCalledWith({}, 'a1', ['google']);
});

it('shows a bank off for an agent on «every account», and turning it on makes the list explicit', async () => {
  mockItems.push(account('b1', 'banco', 'CaixaBank'));
  try {
    await render(<Herramientas />);
    expect(screen.getByLabelText('Dirección usa Banco').props.value).toBe(false);
    expect(screen.getByLabelText('Dirección usa Google').props.value).toBe(true);
    await act(async () => {
      await fireEvent(screen.getByLabelText('Dirección usa Banco'), 'valueChange', true);
    });
    expect(mockSetAccounts).toHaveBeenLastCalledWith({}, 'a1', ['correo', 'google', 'banco']);
  } finally {
    mockItems.pop();
  }
});

describe('keys (secrets-from-the-app.md, slice 2)', () => {
  it('has no keys for an agent that only answers in chat', async () => {
    await render(<Herramientas />);
    expect(screen.queryByText('Claves')).toBeNull();
  });

  it('lists the organisation\'s keys, and one the agent names that nobody stored, each with its switch', async () => {
    mockAgent = { ...mockAgent, name: 'Productor', runner: 'ghostaff', secrets: { ELEVENLABS_API_KEY: 'elevenlabs', BANCO: 'banco' } };
    await render(<Herramientas />);
    expect(screen.getByText('Claves')).toBeOnTheScreen();
    expect(screen.getByLabelText('Productor usa ElevenLabs').props.value).toBe(true);
    expect(screen.getByLabelText('Productor usa Gmail de la tienda').props.value).toBe(false);
    expect(screen.getByText('Espera a que la apruebe quien es propietario')).toBeOnTheScreen();
    expect(screen.getByLabelText('Productor usa Banco').props.value).toBe(true);
    expect(screen.getByText('Falta guardarla en Conexiones')).toBeOnTheScreen();
  });

  it('gives a key and takes one away through set_agent_keys, with every key it keeps', async () => {
    mockAgent = { ...mockAgent, name: 'Productor', runner: 'ghostaff', secrets: { ELEVENLABS_API_KEY: 'elevenlabs' } };
    await render(<Herramientas />);
    mockAgent = { ...mockAgent, secrets: { ELEVENLABS_API_KEY: 'elevenlabs', CORREO_GMAIL: 'correo-gmail' } };
    await act(async () => {
      await fireEvent(screen.getByLabelText('Productor usa Gmail de la tienda'), 'valueChange', true);
    });
    expect(mockSetKeys).toHaveBeenLastCalledWith({}, 'a1', ['elevenlabs', 'correo-gmail']);
    expect(screen.getByLabelText('Productor usa Gmail de la tienda').props.value).toBe(true);
    await act(async () => {
      await fireEvent(screen.getByLabelText('Productor usa ElevenLabs'), 'valueChange', false);
    });
    expect(mockSetKeys).toHaveBeenLastCalledWith({}, 'a1', ['correo-gmail']);
  });

  it('says it was not saved and puts the switch back when the database refuses', async () => {
    mockAgent = { ...mockAgent, isMain: true, secrets: {} };
    mockSetKeys.mockRejectedValueOnce(new Error('only an owner chooses an agent\'s keys'));
    await render(<Herramientas />);
    await act(async () => {
      await fireEvent(screen.getByLabelText('Dirección usa ElevenLabs'), 'valueChange', true);
    });
    expect(screen.getByText(/No se ha guardado/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Dirección usa ElevenLabs').props.value).toBe(false);
  });
});
