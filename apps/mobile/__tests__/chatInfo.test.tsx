import { fireEvent, render, screen } from '@testing-library/react-native';
import ChatInfo from '@/app/(app)/info';

// A chat's info, opened from its header as in WhatsApp: who is in it and how each takes part.

let mockRole: 'owner' | 'member' = 'member';
let mockParams: { agent?: string; thread?: string } = {};
const finanzas = { id: 'a1', orgId: 'o1', name: 'Finanzas', ghost: 'finanzas', department: 'finanzas', runner: 'chat', isMain: false };
const direccion = { id: 'a0', orgId: 'o1', name: 'Dirección', ghost: 'secretaria', department: 'direccion', runner: 'chat', isMain: true };
const mockDelete = jest.fn(async () => {});
let mockFail: { chat?: string; members?: string } = {};
let mockLevelsLoading = false;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), dismissTo: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole, name: 'Panadería' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'bea' } } }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [direccion, finanzas], loading: false }) }));
jest.mock('@/lib/hooks/useChat', () => ({
  useMyLevels: () => ({ levels: mockLevelsLoading ? {} : { a0: 'talk', a1: 'read' }, loading: mockLevelsLoading, error: null, reload: jest.fn() }),
  useChatMembers: () => ({
    members: [
      { userId: 'ana', displayName: 'Ana', role: 'owner', level: 'talk' },
      { userId: 'bea', displayName: 'Bea', role: 'member', level: 'read' },
    ],
    loading: false,
    error: mockFail.chat ?? null,
    reload: jest.fn(),
  }),
  useMembers: () => ({
    members: [
      { userId: 'ana', displayName: 'Ana', role: 'owner' },
      { userId: 'bea', displayName: 'Bea', role: 'member' },
    ],
    loading: false,
    error: mockFail.members ?? null,
  }),
}));
jest.mock('@/lib/avatars', () => ({ useAvatars: () => ({ pathOf: () => null }), usePhotoUrl: () => null }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// agentJob and isMainAgent live in settings.ts, which loads after the fake is asked for: given here.
jest.mock('@ghostaff/shared/services', () => ({
  ...require('@/test/fakeServices').fakeServices({ deleteAgent: (...a: unknown[]) => mockDelete(...(a as [])) }),
  agentJob: () => 'Lleva las cuentas',
  isMainAgent: (a: { isMain?: boolean }) => !!a.isMain,
}));

const router = () => jest.requireMock('expo-router').router as { push: jest.Mock; dismissTo: jest.Mock };

describe('an agent chat\'s info', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = { agent: 'a1', thread: 't1' };
    mockFail = {};
  });

  it('says so when who is in it could not be read, with no count', async () => {
    mockFail = { chat: 'No hay conexión' };
    await render(<ChatInfo />);
    expect(screen.getByText('No hay conexión')).toBeOnTheScreen();
    expect(screen.queryByTestId('chat-info-count')).toBeNull();
  });

  it('shows who is in it and how: the agent answers, an owner writes, who may only see it reads', async () => {
    mockRole = 'member';
    await render(<ChatInfo />);
    expect(screen.getByTestId('chat-info-count')).toHaveTextContent('Chat de 2 personas y Finanzas');
    expect(screen.getByText('Agente · contesta aquí')).toBeOnTheScreen();
    expect(screen.getByText('Propietario · escribe')).toBeOnTheScreen();
    expect(screen.getByText('Bea (tú)')).toBeOnTheScreen();
    expect(screen.getByText('Solo lee')).toBeOnTheScreen();
    expect(screen.getByText(/Si mencionas a otro agente con @, también contesta aquí/)).toBeOnTheScreen();
    // Changing who is in it is an owner's.
    expect(screen.queryByText('Quién puede')).toBeNull();
    expect(screen.queryByText('Quitar del equipo')).toBeNull();
  });

  it('opens its desk, files and notifications', async () => {
    await render(<ChatInfo />);
    await fireEvent.press(screen.getByText('Archivos'));
    expect(router().push).toHaveBeenLastCalledWith('/archivos?thread=t1');
    await fireEvent.press(screen.getByText('Su mesa'));
    expect(router().push).toHaveBeenLastCalledWith('/agente/a1');
    await fireEvent.press(screen.getByText('Notificaciones'));
    expect(router().push).toHaveBeenLastCalledWith('/agente/a1/notificaciones');
  });

  it('lets an owner change who may, and remove the agent after saying its chat goes too', async () => {
    mockRole = 'owner';
    await render(<ChatInfo />);
    await fireEvent.press(screen.getByText('Quién puede'));
    expect(router().push).toHaveBeenLastCalledWith('/acceso/a1');
    await fireEvent.press(screen.getByText('Quitar del equipo'));
    expect(mockDelete).not.toHaveBeenCalled();
    expect(screen.getByText('Se borra también este chat, para todos.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Sí, quitar a Finanzas'));
    expect(mockDelete).toHaveBeenCalledWith({}, 'a1');
    expect(router().dismissTo).toHaveBeenCalledWith('/');
  });

  it('never offers to remove the main agent', async () => {
    mockRole = 'owner';
    mockParams = { agent: 'a0', thread: 't0' };
    await render(<ChatInfo />);
    expect(screen.getByText('Agente principal · contesta aquí')).toBeOnTheScreen();
    expect(screen.getByText('Quién puede')).toBeOnTheScreen();
    expect(screen.queryByText('Quitar del equipo')).toBeNull();
  });
});

describe('General\'s info', () => {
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
});
