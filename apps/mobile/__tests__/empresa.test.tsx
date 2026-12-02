import { fireEvent, render, screen } from '@testing-library/react-native';
import Empresa from '@/app/(app)/(tabs)/empresa';

type Space = { id: string; slug: string; name: string; kind: 'personal' | 'company'; role: 'owner' | 'member'; displayName: string };
let mockActive: Space;

jest.mock('@/lib/tabs', () => ({ useTabScreenTop: () => 0 }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: mockActive, organizations: [mockActive] }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: null, signOut: jest.fn() }) }));
jest.mock('@/lib/hooks/useChat', () => ({ useMembers: () => ({ members: [], reload: jest.fn() }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [], loading: false, error: null, reload: jest.fn() }) }));
jest.mock('@/components/photo/AreaGoals', () => ({ AreaGoals: () => null, useAgentPhotos: () => ({ photos: [], reload: jest.fn() }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useConnections: () => ({ items: [], reload: jest.fn() }), useEngine: () => null }));
jest.mock('@/lib/profile/ProfileContext', () => ({ useProfile: () => ({ profile: { fullName: 'Ana', occupation: null, heardFrom: null, avatarPath: null }, reload: jest.fn() }) }));
jest.mock('@/lib/myPhoto', () => ({ changeMyPhoto: jest.fn(), removeMyPhoto: jest.fn() }));
jest.mock('@/components/chat/Message', () => ({ Avatar: () => null }));
type ChannelState = { address: string | null; link: { externalId: string } | null; busy: boolean; error: string | null; copied: string | null; connect: jest.Mock; disconnect: jest.Mock };
const mockChannels: Record<string, ChannelState> = {};
jest.mock('@/lib/hooks/useChannel', () => ({ useChannel: (channel: string) => mockChannels[channel] }));
const off = (): ChannelState => ({ address: null, link: null, busy: false, error: null, copied: null, connect: jest.fn(), disconnect: jest.fn() });
let mockWhatsapp: ChannelState;
let mockInstagram: ChannelState;
beforeEach(() => {
  mockWhatsapp = mockChannels.whatsapp = off();
  mockInstagram = mockChannels.instagram = off();
});

describe('Empresa', () => {
  it('offers to invite into a company you own', async () => {
    mockActive = { id: 'c1', slug: 'ordago', name: 'Órdago', kind: 'company', role: 'owner', displayName: 'Jaime' };
    await render(<Empresa />);
    expect(screen.getByRole('button', { name: /Invitar a alguien/ })).toBeOnTheScreen();
  });

  it('does not offer it in your personal space, where nobody can be invited', async () => {
    mockActive = { id: 'p1', slug: 'personal', name: 'Personal', kind: 'personal', role: 'owner', displayName: 'Jaime' };
    await render(<Empresa />);
    expect(screen.queryByRole('button', { name: /Invitar a alguien/ })).toBeNull();
  });
});

describe('your profile photo', () => {
  it('offers to put one, or take one with the camera', async () => {
    mockActive = { id: 'o1', slug: 'o', name: 'Panadería', kind: 'company', role: 'owner', displayName: 'Ana' };
    await render(<Empresa />);
    expect(screen.getByText('Poner una foto de perfil')).toBeTruthy();
    expect(screen.getByText('Hacer una foto')).toBeTruthy();
    expect(screen.queryByText('Quitar la foto')).toBeNull();
  });
});

describe('your WhatsApp', () => {
  const space: Space = { id: 'p1', slug: 'personal', name: 'Personal', kind: 'personal', role: 'owner', displayName: 'Ana' };

  it('is not offered when Ghostaff has no number', async () => {
    mockActive = space;
    await render(<Empresa />);
    expect(screen.queryByText('Conectar WhatsApp')).toBeNull();
  });

  it('offers to connect it', async () => {
    mockActive = space;
    mockWhatsapp.address = '+15551234567';
    await render(<Empresa />);
    fireEvent.press(screen.getByText('Conectar WhatsApp'));
    expect(mockWhatsapp.connect).toHaveBeenCalled();
  });

  it('shows the connected number and disconnects it', async () => {
    mockActive = space;
    mockWhatsapp.address = '+15551234567';
    mockWhatsapp.link = { externalId: '+34600111222' };
    await render(<Empresa />);
    expect(screen.getByText('+34600111222')).toBeTruthy();
    expect(screen.queryByText('Conectar WhatsApp')).toBeNull();
    fireEvent.press(screen.getByText('Desconectar WhatsApp'));
    expect(mockWhatsapp.disconnect).toHaveBeenCalled();
  });
});

describe('your Instagram', () => {
  const space: Space = { id: 'p1', slug: 'personal', name: 'Personal', kind: 'personal', role: 'owner', displayName: 'Ana' };

  it('is not offered when Ghostaff has no account', async () => {
    mockActive = space;
    mockWhatsapp.address = '+15551234567';
    await render(<Empresa />);
    expect(screen.getByText('Conectar WhatsApp')).toBeTruthy();
    expect(screen.queryByText('Conectar Instagram')).toBeNull();
  });

  it('offers to connect it, apart from WhatsApp', async () => {
    mockActive = space;
    mockInstagram.address = 'ghostaff.ai';
    await render(<Empresa />);
    fireEvent.press(screen.getByText('Conectar Instagram'));
    expect(mockInstagram.connect).toHaveBeenCalled();
    expect(mockWhatsapp.connect).not.toHaveBeenCalled();
  });

  it('shows what was copied, to paste in the DM', async () => {
    mockActive = space;
    mockInstagram.address = 'ghostaff.ai';
    mockInstagram.copied = 'Hola Ghostaff, vincular K7M2QX';
    await render(<Empresa />);
    expect(screen.getByText('Hemos copiado «Hola Ghostaff, vincular K7M2QX». Pégalo en el chat con @ghostaff.ai y envíalo.')).toBeTruthy();
  });

  it('shows it connected without the Instagram-scoped id, and disconnects it', async () => {
    mockActive = space;
    mockInstagram.address = 'ghostaff.ai';
    mockInstagram.link = { externalId: '1234567890123456' };
    await render(<Empresa />);
    expect(screen.getByText('Instagram conectado')).toBeTruthy();
    expect(screen.queryByText('1234567890123456')).toBeNull();
    fireEvent.press(screen.getByText('Desconectar Instagram'));
    expect(mockInstagram.disconnect).toHaveBeenCalled();
  });
});
