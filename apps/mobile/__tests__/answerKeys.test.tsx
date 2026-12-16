import { fireEvent, render, screen } from '@testing-library/react-native';
import ClavesDeLectura from '@/app/(app)/(tabs)/empresa/claves-lectura';

// «Claves para vuestros sistemas», from Conexiones (approvals-and-autonomy.md PR 1).

let mockRole: 'owner' | 'member' = 'owner';
let mockKeys: unknown[] = [];
let mockAvisos: unknown[] = [];
const mockCreated: unknown[] = [];
const mockRevoked: string[] = [];
const AGENT = '30000000-0000-0000-0000-000000000001';

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/haptics', () => ({ selection: jest.fn() }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole, kind: 'company' } }) }));
jest.mock('@/lib/hooks/useTrays', () => ({
  useTrays: () => ({ trays: [{ id: 't1', agentId: AGENT, name: 'piezas', title: 'Piezas', agent: { name: 'Orgánico', ghost: 'redes' } }] }),
}));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [{ id: AGENT, name: 'Desarrollo', runner: 'ghostaff' }, { id: 'a2', name: 'Charla', runner: 'chat' }] }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listAnswerKeys: async () => mockKeys,
      listAgentAvisos: async () => mockAvisos,
      createAnswerKey: async (_c: unknown, orgId: string, name: string, scope: unknown) => {
        mockCreated.push({ orgId, name, scope });
        mockKeys = [{ id: 'k1', name, scope, createdByName: 'Ana', createdAt: 't', lastUsedAt: null, revokedAt: null }];
        return 'gak_secret';
      },
      revokeAnswerKey: async (_c: unknown, id: string) => {
        mockRevoked.push(id);
        mockKeys = [];
      },
    },
    { real: ['scopeText', 'scopeFromText'] },
  ),
);

beforeEach(() => {
  mockRole = 'owner';
  mockKeys = [];
  mockAvisos = [];
  mockCreated.length = 0;
  mockRevoked.length = 0;
});

describe('read keys', () => {
  it('makes a key for a tray, shows it once, and lists it', async () => {
    await render(<ClavesDeLectura />);
    await fireEvent.changeText(await screen.findByTestId('answer-key-name'), 'Publicador');
    await fireEvent.press(screen.getByTestId(`answer-key-scope-tray:${AGENT}/piezas`));
    await fireEvent.press(screen.getByTestId('answer-key-create'));
    expect(mockCreated).toEqual([{ orgId: 'o1', name: 'Publicador', scope: [{ kind: 'tray', agentId: AGENT, tray: 'piezas' }] }]);
    expect(screen.getByText('gak_secret')).toBeOnTheScreen();
    expect(screen.getByText('Orgánico · Piezas · Sin usar todavía')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Hecho'));
    expect(screen.queryByText('gak_secret')).toBeNull();
  });

  it('makes a key that fires an agent\'s aviso, and offers none when there are none', async () => {
    const { unmount } = await render(<ClavesDeLectura />);
    expect(await screen.findByText('Qué puede leer')).toBeOnTheScreen();
    expect(screen.queryByText('Qué avisos puede mandar')).toBeNull();
    await unmount();
    mockAvisos = [{ id: 'v1', orgId: 'o1', agentId: AGENT, key: 'fallo-grave', label: 'Fallo grave', createdBy: null }];
    await render(<ClavesDeLectura />);
    await fireEvent.changeText(await screen.findByTestId('answer-key-name'), 'Monitorización');
    await fireEvent.press(screen.getByTestId(`answer-key-scope-aviso:${AGENT}/fallo-grave`));
    await fireEvent.press(screen.getByTestId('answer-key-create'));
    expect(mockCreated).toEqual([{ orgId: 'o1', name: 'Monitorización', scope: [{ kind: 'aviso', agentId: AGENT, aviso: 'fallo-grave' }] }]);
    expect(screen.getByText('Desarrollo · Fallo grave · Sin usar todavía')).toBeOnTheScreen();
  });

  it('makes a key that puts an agent to work, only one that can work on its own', async () => {
    await render(<ClavesDeLectura />);
    await fireEvent.changeText(await screen.findByTestId('answer-key-name'), 'Denuncias');
    expect(screen.queryByTestId('answer-key-scope-wake:a2')).toBeNull();
    await fireEvent.press(screen.getByTestId(`answer-key-scope-wake:${AGENT}`));
    await fireEvent.press(screen.getByTestId('answer-key-create'));
    expect(mockCreated).toEqual([{ orgId: 'o1', name: 'Denuncias', scope: [{ kind: 'wake', agentId: AGENT }] }]);
    expect(screen.getByText('Pone a trabajar a Desarrollo · Sin usar todavía')).toBeOnTheScreen();
  });

  it('revokes a key only on a second tap', async () => {
    mockKeys = [{ id: 'k1', name: 'Publicador', scope: [{ kind: 'decisions' }], createdByName: 'Ana', createdAt: 't', lastUsedAt: 't', revokedAt: null }];
    await render(<ClavesDeLectura />);
    await fireEvent.press(await screen.findByTestId('answer-key-Publicador'));
    expect(mockRevoked).toEqual([]);
    await fireEvent.press(screen.getByTestId('answer-key-Publicador'));
    expect(mockRevoked).toEqual(['k1']);
    expect(screen.queryByTestId('answer-key-Publicador')).toBeNull();
  });

  it('asks for a name and something to read before making one', async () => {
    await render(<ClavesDeLectura />);
    expect((await screen.findByTestId('answer-key-create')).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('is for owners only', async () => {
    mockRole = 'member';
    await render(<ClavesDeLectura />);
    expect(await screen.findByText('Solo para propietarios')).toBeOnTheScreen();
  });
});
