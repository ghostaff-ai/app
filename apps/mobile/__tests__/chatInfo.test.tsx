import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import ChatInfo from '@/app/(app)/info';

// General's info, opened from its header as in WhatsApp: who is in it and how each takes part.
// An agent's chat opens the agent's sheet (agentSettings.test.tsx).

let mockParams: { thread?: string } = {};
const finanzas = { id: 'a1', orgId: 'o1', name: 'Finanzas', ghost: 'finanzas', department: 'finanzas', runner: 'chat', isMain: false };
const direccion = { id: 'a0', orgId: 'o1', name: 'Dirección', ghost: 'secretaria', department: 'direccion', runner: 'chat', isMain: true };
let mockFail: { members?: string } = {};
let mockLevelsLoading = false;
let mockRole = 'member';

jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole, name: 'Panadería' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'bea' } } }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [direccion, finanzas], loading: false }) }));
jest.mock('@/lib/hooks/useChat', () => ({
  useMyLevels: () => ({ levels: mockLevelsLoading ? {} : { a0: 'talk', a1: 'read' }, loading: mockLevelsLoading, error: null, reload: jest.fn() }),
  useMembers: () => ({
    members: [
      { userId: 'ana', displayName: 'Ana', role: 'owner' },
      { userId: 'bea', displayName: 'Bea', role: 'member' },
    ],
    loading: false,
    error: mockFail.members ?? null,
  }),
}));
jest.mock('@/lib/avatars', () => ({ useAvatars: () => ({ pathOf: () => null }), usePhoto: () => ({ url: null, failed: () => {} }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// isMainAgent lives in settings.ts, which loads after the fake is asked for: given here.
jest.mock('@ghostaff/shared/services', () => ({
  ...require('@/test/fakeServices').fakeServices({}),
  isMainAgent: (a: { isMain?: boolean }) => !!a.isMain,
}));

const router = () => jest.requireMock('expo-router').router as { push: jest.Mock };

describe('General\'s info', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lists every person, and the agents that answer only when @mentioned', async () => {
    mockParams = { thread: 'g1' };
    await render(<ChatInfo />);
    expect(screen.getByText('2 personas')).toBeOnTheScreen();
    expect(screen.getByText('Bea (tú)')).toBeOnTheScreen();
    // Only the agents the viewer may talk to can be mentioned.
    expect(screen.getByText('Contesta si escribes @Dirección')).toBeOnTheScreen();
    expect(screen.queryByText('Contesta si escribes @Finanzas')).toBeNull();
    expect(screen.getByText(/salvo al que menciones con @/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Archivos'));
    expect(router().push).toHaveBeenLastCalledWith('/archivos?thread=g1');
  });

  it('says the people could not be read instead of «0 personas», and shows no «Ninguno» while the agents load', async () => {
    mockParams = { thread: 'g1' };
    mockFail = { members: 'No hay conexión' };
    mockLevelsLoading = true;
    try {
      await render(<ChatInfo />);
      expect(screen.getByText('No hay conexión')).toBeOnTheScreen();
      expect(screen.queryByText('2 personas')).toBeNull();
      expect(screen.queryByText('Ninguno al que puedas mencionar')).toBeNull();
    } finally {
      mockFail = {};
      mockLevelsLoading = false;
    }
  });

  it('offers to import a chat to an owner on the web, and to nobody else', async () => {
    mockParams = { thread: 'g1' };
    const os = Platform.OS;
    const shown = async (where: string, role: string) => {
      Object.defineProperty(Platform, 'OS', { configurable: true, get: () => where });
      mockRole = role;
      const view = await render(<ChatInfo />);
      const row = screen.queryByText('Importar conversación');
      if (row) await fireEvent.press(row);
      await view.unmount();
      return !!row;
    };
    try {
      expect(await shown('web', 'member')).toBe(false);
      expect(await shown('ios', 'owner')).toBe(false);
      expect(await shown('web', 'owner')).toBe(true);
      expect(router().push).toHaveBeenLastCalledWith('/importar-chat');
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
      mockRole = 'member';
    }
  });
});
