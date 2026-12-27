// What a person chose stays on this device, theirs alone: read before a chat is drawn, put back when it can't be kept,
// and no photo left behind once nothing shows it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import * as mockReact from 'react';
import type { Wallpaper } from '@/lib/wallpapers';

const mockDisk = new Set<string>();
let mockFull = false;
jest.mock('@/lib/deviceFiles', () => ({
  deviceFiles: () => ({
    keepBytes: async (name: string) => {
      if (mockFull) throw new Error('disk full');
      mockDisk.add(name);
    },
    openBytes: async () => {},
    localUri: (name: string) => `file:///${name}`,
    dropBytes: async (name: string) => void mockDisk.delete(name),
  }),
}));
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `p${++mockIds}` }));

type Store = typeof import('@/lib/wallpaperStore');
let store: Store;
/** The app opened again: nothing in memory, the device as it was. */
const reopen = () =>
  jest.isolateModules(() => {
    // The same React that renders the hooks, and the same device.
    jest.doMock('react', () => mockReact);
    jest.doMock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: AsyncStorage }));
    store = require('../lib/wallpaperStore');
  });

const waves: Wallpaper = { drawing: 'ondas', colour: 'azul' };
const stars: Wallpaper = { drawing: 'estrellas', colour: 'rosa' };
const grey: Wallpaper = { drawing: 'liso', colour: 'gris' };
const photo = { data: new Blob(['x']), file: 'file:///picked.jpg' };
/** What a chat shows now. */
const shown = async (chat?: string) => (await renderHook(() => store.useWallpaper(chat))).result.current;

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
  mockDisk.clear();
  mockFull = false;
  mockIds = 0;
  reopen();
  await store.loadWallpapers('ana');
});

it('is one for every chat, and a chat’s own wins until it is taken away', async () => {
  expect(await shown('a1')).toEqual({ wallpaper: grey, own: false });
  await store.setWallpaper(store.EVERY_CHAT, waves);
  await store.setWallpaper('a1', stars);
  expect(await shown('a1')).toEqual({ wallpaper: stars, own: true });
  expect(await shown('a2')).toEqual({ wallpaper: waves, own: false });
  await store.setWallpaper('a1', null);
  expect(await shown('a1')).toEqual({ wallpaper: waves, own: false });
});

it('is there when the app opens again, for that person only', async () => {
  await store.setWallpaper(store.EVERY_CHAT, waves);
  reopen();
  await store.loadWallpapers('bea');
  expect((await shown()).wallpaper).toEqual(grey);
  await store.loadWallpapers('ana');
  expect((await shown()).wallpaper).toEqual(waves);
});

it('holds the chats until it has been read, and has nothing to read with nobody signed in', async () => {
  await store.setWallpaper(store.EVERY_CHAT, waves);
  reopen();
  let answer = () => {};
  const keys = await AsyncStorage.getAllKeys();
  jest.spyOn(AsyncStorage, 'getAllKeys').mockReturnValueOnce(new Promise((r) => (answer = () => r(keys))));
  const { result } = await renderHook(() => store.useWallpapersReady('ana'));
  expect(result.current).toBe(false);
  await act(async () => answer());
  expect(result.current).toBe(true);
  expect((await shown()).wallpaper).toEqual(waves);
  expect((await renderHook(() => store.useWallpapersReady(null))).result.current).toBe(true);
});

it('opens with the default when what was kept can’t be read', async () => {
  reopen();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(AsyncStorage, 'getAllKeys').mockRejectedValueOnce(new Error('broken'));
  await store.loadWallpapers('ana');
  expect((await renderHook(() => store.useWallpapersReady('ana'))).result.current).toBe(true);
  expect((await shown()).wallpaper).toEqual(grey);
});

it('goes back to the one before when it can’t be written, unless another was chosen since', async () => {
  await store.setWallpaper('a1', waves);
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
  await expect(store.setWallpaper('a1', stars)).rejects.toThrow('full');
  expect((await shown('a1')).wallpaper).toEqual(waves);

  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
  const refused = store.setWallpaper('a1', stars);
  const later = store.setWallpaper('a1', { ...waves, colour: 'arena' });
  await expect(refused).rejects.toThrow('full');
  await later;
  expect((await shown('a1')).wallpaper.colour).toBe('arena');
});

describe('a photo', () => {
  it('goes over the drawing, a little dimmed, and its file goes when it is replaced or removed', async () => {
    await store.setWallpaper('a1', waves);
    await store.setWallpaperPhoto('a1', photo);
    expect((await shown('a1')).wallpaper).toEqual({ ...waves, photo: { name: 'p1.jpg', dim: 1 } });
    await store.setWallpaperPhoto('a1', photo);
    expect([...mockDisk]).toEqual(['p2.jpg']);
    await store.setWallpaper('a1', { ...waves, photo: { name: 'p2.jpg', dim: 3 } });
    expect([...mockDisk]).toEqual(['p2.jpg']);
    await store.setWallpaper('a1', stars);
    expect([...mockDisk]).toEqual([]);
  });

  it('that can’t be kept leaves the wallpaper as it was, and no file', async () => {
    await store.setWallpaper('a1', waves);
    mockFull = true;
    await expect(store.setWallpaperPhoto('a1', photo)).rejects.toThrow('disk full');
    mockFull = false;
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
    await expect(store.setWallpaperPhoto('a1', photo)).rejects.toThrow('full');
    expect((await shown('a1')).wallpaper).toEqual(waves);
    expect([...mockDisk]).toEqual([]);
  });

  it('isn’t left behind when the wallpaper chosen over it is written just after', async () => {
    const one = store.setWallpaperPhoto('a1', photo);
    await one;
    await Promise.all([store.setWallpaper('a1', stars), store.setWallpaper('a1', waves)]);
    expect([...mockDisk]).toEqual([]);
  });
});

it('forgets a person’s, photos included, and nobody else’s', async () => {
  await store.setWallpaperPhoto('a1', photo);
  await store.loadWallpapers('bea');
  await store.setWallpaperPhoto(store.EVERY_CHAT, photo);
  await store.forgetWallpapers('ana');
  expect([...mockDisk]).toEqual(['p2.jpg']);
  expect((await shown()).wallpaper.photo?.name).toBe('p2.jpg');
  await store.forgetWallpapers('bea');
  expect((await shown()).wallpaper).toEqual(grey);
  expect((await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('ghostaff.wallpaper.'))).toEqual([]);
});
