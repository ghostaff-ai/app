import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Cuenta from '@/app/(app)/(tabs)/empresa/cuenta';

type Space = { id: string; slug: string; name: string; kind: 'personal' | 'company'; role: 'owner' | 'member'; displayName: string };
let mockActive: Space;
const mockSignOut = jest.fn();

// «Tu cuenta», from the space's logo: who you are, your photo, notifications, WhatsApp and Instagram, and signing out.

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: mockActive, organizations: [mockActive] }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u1', email: 'ana@example.com' } }, signOut: mockSignOut }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/avatars', () => ({ useAvatars: () => ({ reload: jest.fn() }) }));
jest.mock('@/lib/profile/ProfileContext', () => ({ useProfile: () => ({ profile: { fullName: 'Ana', occupation: null, heardFrom: null, avatarPath: null }, reload: jest.fn() }) }));
const mockGrowth = jest.fn();
const mockShow = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ getSpaceGrowth: () => mockGrowth(), showGrowth: (_c: unknown, on: boolean) => mockShow(on) }),
);
jest.mock('@/lib/myPhoto', () => ({ changeMyPhoto: jest.fn(), removeMyPhoto: jest.fn() }));
jest.mock('@/components/chat/Avatar', () => ({ Avatar: () => null }));
type ChannelState = { address: string | null; link: { externalId: string } | null; busy: boolean; error: string | null; copied: string | null; connect: jest.Mock; disconnect: jest.Mock };
const mockChannels: Record<string, ChannelState> = {};
jest.mock('@/lib/hooks/useChannel', () => ({ useChannel: (channel: string) => mockChannels[channel] }));
const off = (): ChannelState => ({ address: null, link: null, busy: false, error: null, copied: null, connect: jest.fn(), disconnect: jest.fn() });
let mockWhatsapp: ChannelState;
let mockInstagram: ChannelState;
beforeEach(() => {
  mockGrowth.mockReset().mockRejectedValue(new Error('unread'));
  mockShow.mockReset().mockResolvedValue(undefined);
  mockWhatsapp = mockChannels.whatsapp = off();
  mockInstagram = mockChannels.instagram = off();
});

describe('who you are', () => {
  it('shows your name and email, not the company, and signs out', async () => {
    mockActive = { id: 'o1', slug: 'o', name: 'Panadería', kind: 'company', role: 'owner', displayName: 'Ana' };
    await render(<Cuenta />);
    expect(screen.getByText('Ana')).toBeTruthy();
    expect(screen.getByText('ana@example.com')).toBeTruthy();
    expect(screen.queryByText('Panadería')).toBeNull();
    await fireEvent.press(screen.getByTestId('sign-out'));
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });
});

describe('your profile photo', () => {
  it('offers to put one, or take one with the camera', async () => {
    mockActive = { id: 'o1', slug: 'o', name: 'Panadería', kind: 'company', role: 'owner', displayName: 'Ana' };
    await render(<Cuenta />);
    expect(screen.getByText('Poner una foto de perfil')).toBeTruthy();
    expect(screen.getByText('Hacer una foto')).toBeTruthy();
    expect(screen.queryByText('Quitar la foto')).toBeNull();
  });
});

describe('your notifications', () => {
  it('opens Notificaciones', async () => {
    mockActive = { id: 'o1', slug: 'o', name: 'Panadería', kind: 'company', role: 'member', displayName: 'Ana' };
    await render(<Cuenta />);
    fireEvent.press(screen.getByText('Notificaciones'));
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/empresa/notificaciones');
  });
});

describe('Dirección’s level (direccion-goes-after-you.md, decision 8)', () => {
  const counts = { notes: 1, accounts: 0, ways: 0, agents: 0, routines: 0, rules: 0 };
  // One space per test: what one kept is not the other's.
  const space = (id: string): Space => ({ id, slug: id, name: 'Panadería', kind: 'company', role: 'member', displayName: 'Ana' });

  it('hides it at once and stores it', async () => {
    mockActive = space('g1');
    mockGrowth.mockResolvedValue({ counts, shown: true });
    let stored = () => {};
    mockShow.mockReturnValue(new Promise<void>((done) => (stored = done)));
    await render(<Cuenta />);
    const toggle = await screen.findByTestId('growth-shown');
    expect(toggle.props.value).toBe(true);
    await fireEvent(toggle, 'valueChange', false);
    expect(screen.getByTestId('growth-shown').props.value).toBe(false);
    mockGrowth.mockResolvedValue({ counts, shown: false });
    await act(async () => stored());
    expect(mockShow).toHaveBeenCalledWith(false);
    expect(screen.getByTestId('growth-shown').props.value).toBe(false);
  });

  it('goes back to what it was, and says so, when it can’t be stored', async () => {
    mockActive = space('g2');
    mockGrowth.mockResolvedValue({ counts, shown: true });
    mockShow.mockRejectedValue(new Error('boom'));
    await render(<Cuenta />);
    await fireEvent(await screen.findByTestId('growth-shown'), 'valueChange', false);
    await waitFor(() => expect(screen.getByTestId('growth-shown').props.value).toBe(true));
    expect(screen.queryByText('Lo que sabe y lo que hace solo, en su chat y en Cerebro')).toBeNull();
  });
});

describe('your WhatsApp', () => {
  const space: Space = { id: 'p1', slug: 'personal', name: 'Personal', kind: 'personal', role: 'owner', displayName: 'Ana' };

  it('is not offered when Ghostaff has no number', async () => {
    mockActive = space;
    await render(<Cuenta />);
    expect(screen.queryByText('Conectar WhatsApp')).toBeNull();
  });

  it('offers to connect it', async () => {
    mockActive = space;
    mockWhatsapp.address = '+15551234567';
    await render(<Cuenta />);
    fireEvent.press(screen.getByText('Conectar WhatsApp'));
    expect(mockWhatsapp.connect).toHaveBeenCalled();
  });

  it('shows the connected number and disconnects it', async () => {
    mockActive = space;
    mockWhatsapp.address = '+15551234567';
    mockWhatsapp.link = { externalId: '+34600111222' };
    await render(<Cuenta />);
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
    await render(<Cuenta />);
    expect(screen.getByText('Conectar WhatsApp')).toBeTruthy();
    expect(screen.queryByText('Conectar Instagram')).toBeNull();
  });

  it('offers to connect it, apart from WhatsApp', async () => {
    mockActive = space;
    mockInstagram.address = 'ghostaff.ai';
    await render(<Cuenta />);
    fireEvent.press(screen.getByText('Conectar Instagram'));
    expect(mockInstagram.connect).toHaveBeenCalled();
    expect(mockWhatsapp.connect).not.toHaveBeenCalled();
  });

  it('shows what was copied, to paste in the DM', async () => {
    mockActive = space;
    mockInstagram.address = 'ghostaff.ai';
    mockInstagram.copied = 'Hola Ghostaff, vincular K7M2QX';
    await render(<Cuenta />);
    expect(screen.getByText('Hemos copiado «Hola Ghostaff, vincular K7M2QX». Pégalo en el chat con @ghostaff.ai y envíalo.')).toBeTruthy();
  });

  it('shows it connected without the Instagram-scoped id, and disconnects it', async () => {
    mockActive = space;
    mockInstagram.address = 'ghostaff.ai';
    mockInstagram.link = { externalId: '1234567890123456' };
    await render(<Cuenta />);
    expect(screen.getByText('Instagram conectado')).toBeTruthy();
    expect(screen.queryByText('1234567890123456')).toBeNull();
    fireEvent.press(screen.getByText('Desconectar Instagram'));
    expect(mockInstagram.disconnect).toHaveBeenCalled();
  });
});
