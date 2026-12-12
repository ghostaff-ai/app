import { fireEvent, render, screen } from '@testing-library/react-native';
import ClavesDeLectura from '@/app/(app)/(tabs)/empresa/claves-lectura';

// «Claves de lectura», from Conexiones (approvals-and-autonomy.md PR 1).

let mockRole: 'owner' | 'member' = 'owner';
let mockKeys: unknown[] = [];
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
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listAnswerKeys: async () => mockKeys,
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
