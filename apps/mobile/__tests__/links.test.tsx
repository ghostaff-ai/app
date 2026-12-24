import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { FileBubble } from '@/components/chat/FileBubble';
import { Avatar } from '@/components/chat/Avatar';
import { AvatarsProvider, useAvatars, usePhoto } from '@/lib/avatars';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cacheWritten, clearCache, setCacheOwner } from '@/lib/cache';
import { signedLink } from '@/lib/links';
import { Text } from 'react-native';

// A picture's link is signed once and shared by every place that draws it: a new token each time is a new address,
// and the phone downloads the same photo again.

let mockSigned = 0;
const mockFile = jest.fn(async (_c: unknown, path: string) => `https://files/${path}?token=${++mockSigned}`);
const mockAvatar = jest.fn(async (_c: unknown, path: string) => `https://avatars/${path}?token=${++mockSigned}`);
const mockMembers = jest.fn(async (_c: unknown, _org: string): Promise<Record<string, string>> => ({}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({ fileUrl: (c: unknown, p: string) => mockFile(c, p), avatarUrl: (c: unknown, p: string) => mockAvatar(c, p), memberAvatars: (c: unknown, o: string) => mockMembers(c, o) }));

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
  const Face = () => <Text testID="face">{usePhoto('a').url}</Text>;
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

describe('after the app is opened again', () => {
  /** The links are written a moment after they are signed; what is in memory goes, the phone keeps its copy. */
  const written = async () => {
    jest.advanceTimersByTime(1000);
    await cacheWritten();
  };
  const reopen = (as = 'ana') => {
    setCacheOwner(null);
    setCacheOwner(as);
  };
  const onPhone = async () => {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.includes('signedLinks'));
    return (await AsyncStorage.multiGet(keys)).map(([, v]) => v).join();
  };

  it('uses the link it had', async () => {
    const face = await signedLink('avatars', 'a');
    await written();
    reopen();
    expect(await signedLink('avatars', 'a')).toBe(face);
    expect(mockAvatar).toHaveBeenCalledTimes(1);
  });

  it('keeps both the links from before and the new ones for the time after', async () => {
    const a = await signedLink('avatars', 'a');
    await written();
    reopen();
    const b = await signedLink('avatars', 'b');
    await written();
    reopen();
    expect([await signedLink('avatars', 'a'), await signedLink('avatars', 'b')]).toEqual([a, b]);
  });

  it.each([
    ['ran out meanwhile', 51 * MINUTE],
    ['says it was signed later than now', -5 * MINUTE],
  ])('signs again one that %s', async (_why, passed) => {
    const face = await signedLink('avatars', 'a');
    await written();
    reopen();
    jest.setSystemTime(Date.now() + passed);
    expect(await signedLink('avatars', 'a')).not.toBe(face);
  });

  it('lets a link live no longer for having been kept', async () => {
    const face = await signedLink('avatars', 'a');
    jest.advanceTimersByTime(30 * MINUTE);
    await signedLink('avatars', 'b');
    await written();
    reopen();
    jest.advanceTimersByTime(21 * MINUTE);
    expect(await signedLink('avatars', 'a')).not.toBe(face);
  });

  it('never gives a link to another person, not even one still being read when they came in', async () => {
    const face = await signedLink('avatars', 'a');
    await written();
    reopen();
    const late = signedLink('avatars', 'a'); // reads Ana's links from the phone
    setCacheOwner('bea');
    expect(await signedLink('avatars', 'a')).not.toBe(face);
    await late;
    expect(await signedLink('avatars', 'a')).not.toBe(face);
    await written();
    expect(await AsyncStorage.getItem('ghostaff.cache.bea:signedLinks')).not.toContain(face);
  });

  it('is wiped from the phone on sign-out, with nothing written afterwards', async () => {
    await signedLink('avatars', 'a');
    await written();
    expect(await onPhone()).toContain('avatars/a');
    await signedLink('avatars', 'b'); // its write is still waiting
    await clearCache();
    await written();
    expect(await onPhone()).toBe('');
  });

  it('writes many links once, and keeps only the newest hundred', async () => {
    for (let i = 0; i < 120; i++) {
      jest.setSystemTime(Date.now() + 1);
      await signedLink('documents', `p${i}`);
    }
    await written();
    expect(jest.mocked(AsyncStorage.setItem).mock.calls.filter(([k]) => k.includes('signedLinks'))).toHaveLength(1);
    const stored = JSON.parse(await onPhone()) as Record<string, unknown>;
    expect(Object.keys(stored)).toHaveLength(100);
    expect(stored).toHaveProperty(['documents/p119']);
    expect(stored).not.toHaveProperty(['documents/p0']);
  });

  /** Lets what was read and signed reach the screen. */
  const settled = () => act(async () => {
      for (let i = 0; i < 50; i++) await Promise.resolve();
    });
  const face = () => screen.queryByTestId('avatar-photo', { includeHiddenElements: true })?.props.source.uri;

  it('shows a face before the network answers', async () => {
    mockMembers.mockResolvedValueOnce({ luis: 'luis.jpg' });
    const Screen = () => (
      <AvatarsProvider orgId="o">
        <Avatar name="Luis Gil" id="luis" />
      </AvatarsProvider>
    );
    const first = await render(<Screen />);
    const uri = face();
    expect(uri).toContain('luis.jpg');
    await first.unmount();
    await written();
    reopen();
    mockMembers.mockReturnValueOnce(new Promise(() => {}));
    await render(<Screen />);
    await settled();
    expect(face()).toBe(uri);
    expect(mockAvatar).toHaveBeenCalledTimes(1);
  });

  it('signs a face again, once, when its kept link does not open, and shows the initials if that fails too', async () => {
    await signedLink('avatars', 'luis.jpg');
    await written();
    reopen();
    jest.setSystemTime(Date.now() + 20 * MINUTE);
    await render(<Avatar name="Luis Gil" id="luis" path="luis.jpg" />);
    await settled();
    const old = face();
    await fireEvent(screen.getByTestId('avatar-photo', { includeHiddenElements: true }), 'error');
    await settled();
    expect(face()).toBeTruthy();
    expect(face()).not.toBe(old);
    await fireEvent(screen.getByTestId('avatar-photo', { includeHiddenElements: true }), 'error');
    await settled();
    expect(face()).toBeUndefined();
    expect(screen.getByText('LG', { includeHiddenElements: true })).toBeTruthy();
    expect(mockAvatar).toHaveBeenCalledTimes(2);
  });
});

it('reads the photos again after one changed, not the answer that was already on its way', async () => {
  let answer: (p: Record<string, string>) => void = () => {};
  mockMembers.mockReturnValueOnce(new Promise((r) => (answer = r))).mockResolvedValueOnce({ luis: 'new.jpg' });
  let reload = () => {};
  const Reader = () => {
    const avatars = useAvatars();
    reload = avatars.reload;
    return <Text testID="path">{avatars.pathOf('luis')}</Text>;
  };
  await render(
    <AvatarsProvider orgId="o">
      <Reader />
    </AvatarsProvider>,
  );
  await act(async () => {
    reload();
    answer({ luis: 'old.jpg' });
  });
  expect(screen.getByTestId('path')).toHaveTextContent('new.jpg');
});
