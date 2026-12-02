import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { useChannel } from '@/lib/hooks/useChannel';

// Linking your WhatsApp or Instagram to Ghostaff's (whatsapp-instagram-channels.md).

const mockOffered = jest.fn();
const mockLinks = jest.fn();
const mockStart = jest.fn();
const mockRemove = jest.fn();
const mockCopy = jest.fn();
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      offeredChannels: () => mockOffered(),
      listMyChannelLinks: () => mockLinks(),
      startChannelLink: (_c: unknown, channel: string) => mockStart(channel),
      removeChannelLink: (_c: unknown, channel: string) => mockRemove(channel),
    },
    { real: ['whatsappLinkUrl', 'instagramLinkUrl', 'linkMessage'] },
  ),
);
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const mockEngine = { url: 'http://engine', token: async () => 't' };
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));

beforeEach(() => {
  jest.clearAllMocks();
  mockOffered.mockResolvedValue({ whatsapp: { number: '+15551234567' }, instagram: { username: 'ghostaff.ai' } });
  mockLinks.mockResolvedValue([]);
  mockCopy.mockResolvedValue(true);
});

describe('useChannel for WhatsApp', () => {
  it('opens WhatsApp on Ghostaff\'s number with a fresh code written', async () => {
    mockStart.mockResolvedValue('K7M2QX');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { result } = await renderHook(() => useChannel('whatsapp'));
    await waitFor(() => expect(result.current.address).toBe('+15551234567'));
    await act(() => result.current.connect());
    expect(mockStart).toHaveBeenCalledWith('whatsapp');
    expect(open).toHaveBeenCalledWith('https://wa.me/15551234567?text=Hola%20Ghostaff%2C%20vincular%20K7M2QX');
    expect(mockCopy).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });

  it('says so when no code could be had, and opens nothing', async () => {
    mockStart.mockRejectedValue(new Error('down'));
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { result } = await renderHook(() => useChannel('whatsapp'));
    await waitFor(() => expect(result.current.address).not.toBeNull());
    await act(() => result.current.connect());
    expect(open).not.toHaveBeenCalled();
    expect(result.current.error).toBe('No se ha podido abrir WhatsApp. Inténtalo otra vez.');
  });

  it('shows the linked number and disconnects it', async () => {
    mockLinks.mockResolvedValue([{ channel: 'whatsapp', externalId: '+34600111222', spaceId: null, linkedAt: '2026-12-01T10:00:00Z' }]);
    mockRemove.mockResolvedValue(undefined);
    const { result } = await renderHook(() => useChannel('whatsapp'));
    await waitFor(() => expect(result.current.link?.externalId).toBe('+34600111222'));
    await act(() => result.current.disconnect());
    expect(mockRemove).toHaveBeenCalledWith('whatsapp');
    expect(result.current.link).toBeNull();
  });

  it('offers nothing when the engine has no number', async () => {
    mockOffered.mockResolvedValue({ whatsapp: null, instagram: null });
    const { result } = await renderHook(() => useChannel('whatsapp'));
    await waitFor(() => expect(mockLinks).toHaveBeenCalled());
    expect(result.current.address).toBeNull();
  });
});

describe('useChannel for Instagram', () => {
  it('copies the linking message and opens a DM to Ghostaff\'s account, whose links take no text', async () => {
    mockStart.mockResolvedValue('K7M2QX');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { result } = await renderHook(() => useChannel('instagram'));
    await waitFor(() => expect(result.current.address).toBe('ghostaff.ai'));
    await act(() => result.current.connect());
    expect(mockStart).toHaveBeenCalledWith('instagram');
    expect(mockCopy).toHaveBeenCalledWith('Hola Ghostaff, vincular K7M2QX');
    expect(open).toHaveBeenCalledWith('https://ig.me/m/ghostaff.ai');
    expect(result.current.copied).toBe('Hola Ghostaff, vincular K7M2QX');
  });

  it('keeps its own link apart from WhatsApp\'s, and forgets the copied message once linked', async () => {
    mockStart.mockResolvedValue('K7M2QX');
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    mockLinks.mockResolvedValue([{ channel: 'whatsapp', externalId: '+34600111222', spaceId: null, linkedAt: '2026-12-01T10:00:00Z' }]);
    const { result } = await renderHook(() => useChannel('instagram'));
    await waitFor(() => expect(result.current.address).toBe('ghostaff.ai'));
    expect(result.current.link).toBeNull();
    await act(() => result.current.connect());
    mockLinks.mockResolvedValue([{ channel: 'instagram', externalId: '1234567890123456', spaceId: null, linkedAt: '2026-12-02T10:00:00Z' }]);
    await act(() => result.current.reload());
    expect(result.current.link?.externalId).toBe('1234567890123456');
    expect(result.current.copied).toBeNull();
  });

  it('offers nothing to an engine older than Instagram', async () => {
    mockOffered.mockResolvedValue({ whatsapp: { number: '+15551234567' }, instagram: null });
    const { result } = await renderHook(() => useChannel('instagram'));
    await waitFor(() => expect(mockLinks).toHaveBeenCalled());
    expect(result.current.address).toBeNull();
  });
});
