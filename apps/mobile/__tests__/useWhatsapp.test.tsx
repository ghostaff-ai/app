import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { useWhatsapp } from '@/lib/hooks/useWhatsapp';

// Linking your WhatsApp to Ghostaff's number (whatsapp-instagram-channels.md).

const mockOffered = jest.fn();
const mockLinks = jest.fn();
const mockStart = jest.fn();
const mockRemove = jest.fn();
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      offeredChannels: () => mockOffered(),
      listMyChannelLinks: () => mockLinks(),
      startChannelLink: (_c: unknown, channel: string) => mockStart(channel),
      removeChannelLink: (_c: unknown, channel: string) => mockRemove(channel),
    },
    { real: ['whatsappLinkUrl', 'linkMessage'] },
  ),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const mockEngine = { url: 'http://engine', token: 't' };
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));

beforeEach(() => {
  jest.clearAllMocks();
  mockOffered.mockResolvedValue({ whatsapp: { number: '+15551234567' } });
  mockLinks.mockResolvedValue([]);
});

describe('useWhatsapp', () => {
  it('opens WhatsApp on Ghostaff\'s number with a fresh code written', async () => {
    mockStart.mockResolvedValue('K7M2QX');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { result } = await renderHook(() => useWhatsapp());
    await waitFor(() => expect(result.current.number).toBe('+15551234567'));
    await act(() => result.current.connect());
    expect(mockStart).toHaveBeenCalledWith('whatsapp');
    expect(open).toHaveBeenCalledWith('https://wa.me/15551234567?text=Hola%20Ghostaff%2C%20vincular%20K7M2QX');
    expect(result.current.error).toBeNull();
  });

  it('says so when no code could be had, and opens nothing', async () => {
    mockStart.mockRejectedValue(new Error('down'));
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { result } = await renderHook(() => useWhatsapp());
    await waitFor(() => expect(result.current.number).not.toBeNull());
    await act(() => result.current.connect());
    expect(open).not.toHaveBeenCalled();
    expect(result.current.error).toBe('No se ha podido abrir WhatsApp. Inténtalo otra vez.');
  });

  it('shows the linked number and disconnects it', async () => {
    mockLinks.mockResolvedValue([{ channel: 'whatsapp', externalId: '+34600111222', spaceId: null, linkedAt: '2026-12-01T10:00:00Z' }]);
    mockRemove.mockResolvedValue(undefined);
    const { result } = await renderHook(() => useWhatsapp());
    await waitFor(() => expect(result.current.link?.externalId).toBe('+34600111222'));
    await act(() => result.current.disconnect());
    expect(mockRemove).toHaveBeenCalledWith('whatsapp');
    expect(result.current.link).toBeNull();
  });

  it('offers nothing when the engine has no number', async () => {
    mockOffered.mockResolvedValue({ whatsapp: null });
    const { result } = await renderHook(() => useWhatsapp());
    await waitFor(() => expect(mockLinks).toHaveBeenCalled());
    expect(result.current.number).toBeNull();
  });
});
