import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { FileBubble } from '@/components/chat/FileBubble';
import { usePhotoUrl } from '@/lib/avatars';
import { clearCache, setCacheOwner } from '@/lib/cache';
import { signedLink } from '@/lib/links';
import { Text } from 'react-native';

// A picture's link is signed once and shared by every place that draws it: a new token each time is a new address,
// and the phone downloads the same photo again.

let mockSigned = 0;
const mockFile = jest.fn(async (_c: unknown, path: string) => `https://files/${path}?token=${++mockSigned}`);
const mockAvatar = jest.fn(async (_c: unknown, path: string) => `https://avatars/${path}?token=${++mockSigned}`);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({ fileUrl: (c: unknown, p: string) => mockFile(c, p), avatarUrl: (c: unknown, p: string) => mockAvatar(c, p), memberAvatars: async () => ({}) }));

const photo = (path: string) => ({ type: 'document' as const, path, mediaType: 'image/jpeg', name: 'factura.jpg', size: 1, width: 4, height: 3 });
const shownUri = () => screen.getByTestId('file-photo').props.source.uri;
const MINUTE = 60_000;

beforeEach(async () => {
  jest.useFakeTimers();
  await clearCache();
  setCacheOwner('ana');
  jest.clearAllMocks();
  mockSigned = 0;
});
afterEach(() => jest.useRealTimers());

it('draws a photo that comes back on screen from the link it had, on its first render', async () => {
  const first = await render(<FileBubble part={photo('o/t/m/a.jpg')} mine />);
  const uri = shownUri();
  await first.unmount();
  await render(<FileBubble part={photo('o/t/m/a.jpg')} mine />);
  expect(shownUri()).toBe(uri);
  expect(mockFile).toHaveBeenCalledTimes(1);
});

it('asks once when several places want the same photo at the same time', async () => {
  await Promise.all([signedLink('documents', 'a'), signedLink('documents', 'a'), signedLink('documents', 'b')]);
  expect(mockFile).toHaveBeenCalledTimes(2);
});

it('keeps each bucket apart, and a face shares the same store', async () => {
  const Face = () => <Text testID="face">{usePhotoUrl('a')}</Text>;
  await signedLink('documents', 'a');
  const url = await signedLink('avatars', 'a');
  await render(<Face />);
  expect(screen.getByTestId('face')).toHaveTextContent(url);
  expect(mockAvatar).toHaveBeenCalledTimes(1);
});

it('signs again once the link is about to run out', async () => {
  const url = await signedLink('documents', 'a');
  jest.advanceTimersByTime(49 * MINUTE);
  expect(await signedLink('documents', 'a')).toBe(url);
  jest.advanceTimersByTime(2 * MINUTE);
  expect(await signedLink('documents', 'a')).not.toBe(url);
});

it('asks for another link when the one on screen has run out, and only once if that fails too', async () => {
  await render(<FileBubble part={photo('a')} mine />);
  const old = shownUri();
  await act(async () => void jest.advanceTimersByTime(70 * MINUTE));
  await fireEvent(screen.getByTestId('file-photo'), 'error');
  expect(shownUri()).not.toBe(old);
  await fireEvent(screen.getByTestId('file-photo'), 'error');
  expect(mockFile).toHaveBeenCalledTimes(2);
});

it('tries again after a link could not be signed', async () => {
  mockFile.mockRejectedValueOnce(new Error('sin conexión'));
  await expect(signedLink('documents', 'a')).rejects.toThrow('sin conexión');
  await expect(signedLink('documents', 'a')).resolves.toContain('a?token');
});

it.each([
  ['the person signs out', () => void clearCache()],
  ['someone else signs in', () => setCacheOwner('bea')],
])('forgets the links when %s, one being signed too', async (_when, leave) => {
  const before = await signedLink('documents', 'a');
  const late = signedLink('documents', 'b');
  leave();
  const lateUrl = await late;
  expect(await signedLink('documents', 'a')).not.toBe(before);
  expect(await signedLink('documents', 'b')).not.toBe(lateUrl);
});
