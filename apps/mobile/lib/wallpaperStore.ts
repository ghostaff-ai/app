import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { useEffect, useSyncExternalStore } from 'react';
import { type Bytes, deviceFiles } from './deviceFiles';
import { DEFAULT_WALLPAPER, parseWallpaper, type Wallpaper } from './wallpapers';

// The wallpapers a person chose (docs/decisions/chat-wallpapers.md): one for every chat and, where they want, another
// for a single chat. On this device only, per person, so two people who share it don't see each other's; signing out
// keeps them, deleting the account deletes them. Read once, before any chat is drawn (useWallpapersReady), so a chat
// never opens on one and then shows another.

const PREFIX = 'ghostaff.wallpaper.';
const photos = deviceFiles({ folder: 'wallpapers', database: 'ghostaff.wallpapers' });

/** The one for every chat without its own. */
export const EVERY_CHAT = 'all';
/** General's name here, one per organisation; an agent's chat goes by the agent's id. */
export const generalChat = (orgId: string) => `general:${orgId}`;

interface Held {
  owner: string | null;
  ready: boolean;
  chosen: ReadonlyMap<string, Wallpaper>;
}
let held: Held = { owner: null, ready: false, chosen: new Map() };
/** What the device has, which what is shown runs ahead of while it is written. */
let stored = new Map<string, Wallpaper>();
/** The writes, one after another. */
let writing: Promise<void> = Promise.resolve();

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function set(next: Held): void {
  held = next;
  for (const l of listeners) l();
}
function show(chat: string, wallpaper: Wallpaper | null): void {
  const chosen = new Map(held.chosen);
  if (wallpaper) chosen.set(chat, wallpaper);
  else chosen.delete(chat);
  set({ ...held, chosen });
}

const keyOf = (owner: string, chat: string) => `${PREFIX}${owner}:${chat}`;

const keysOf = async (owner: string) => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(keyOf(owner, '')));

async function readAll(owner: string): Promise<Map<string, Wallpaper>> {
  const prefix = keyOf(owner, '');
  const keys = await keysOf(owner);
  const found = new Map<string, Wallpaper>();
  if (!keys.length) return found;
  for (const [key, raw] of await AsyncStorage.multiGet(keys)) {
    const wallpaper = parseWallpaper(raw);
    if (wallpaper) found.set(key.slice(prefix.length), wallpaper);
  }
  return found;
}

const photosIn = (all: ReadonlyMap<string, Wallpaper>) => [...all.values()].flatMap((w) => w.photo?.name ?? []);

/** Reads what `owner` chose. Where it can't be read, the chats have the default. */
export async function loadWallpapers(owner: string): Promise<void> {
  if (held.owner === owner) return;
  set({ owner, ready: false, chosen: new Map() });
  stored = new Map();
  let chosen = new Map<string, Wallpaper>();
  try {
    chosen = await readAll(owner);
    await photos.openBytes(photosIn(chosen));
  } catch (e) {
    console.warn('[wallpaper] not read', e);
  }
  if (held.owner !== owner) return;
  stored = new Map(chosen);
  set({ owner, ready: true, chosen });
}

/** Whether what this person chose has been read; nothing to wait for with nobody signed in. */
export function useWallpapersReady(userId: string | null): boolean {
  useEffect(() => {
    if (userId) void loadWallpapers(userId);
  }, [userId]);
  const now = useSyncExternalStore(subscribe, () => held, () => held);
  return !userId || (now.owner === userId && now.ready);
}

/** The wallpaper of a chat, its own or else the one for every chat, and whether it is its own. */
export function useWallpaper(chat: string = EVERY_CHAT): { wallpaper: Wallpaper; own: boolean } {
  const { chosen } = useSyncExternalStore(subscribe, () => held, () => held);
  const own = chosen.get(chat);
  return { wallpaper: own ?? chosen.get(EVERY_CHAT) ?? DEFAULT_WALLPAPER, own: !!own };
}

/** Where a wallpaper's photo is, to draw it; null when it isn't here. */
export const photoUri = (name: string): string | null => photos.localUri(name);

/** A photo nothing shows any more. One that can't be deleted takes room and nothing else. */
const drop = (name: string) => photos.dropBytes(name).catch((e: unknown) => console.warn('[wallpaper] photo not deleted', e));

/**
 * Puts a wallpaper on a chat, or on every chat; null takes it away. Shown at once; when the device can't keep it, the
 * one before comes back and this rejects.
 */
export async function setWallpaper(chat: string, next: Wallpaper | null): Promise<void> {
  const { owner } = held;
  if (!owner) throw new Error('nobody signed in');
  show(chat, next);
  const write = writing.then(async () => {
    const key = keyOf(owner, chat);
    if (next) await AsyncStorage.setItem(key, JSON.stringify(next));
    else await AsyncStorage.removeItem(key);
    if (held.owner !== owner) return;
    const before = stored.get(chat);
    if (next) stored.set(chat, next);
    else stored.delete(chat);
    if (before?.photo && before.photo.name !== next?.photo?.name) await drop(before.photo.name);
  });
  writing = write.catch(() => undefined);
  try {
    await write;
  } catch (e) {
    // Only if nothing was chosen after it.
    if (held.owner === owner && (held.chosen.get(chat) ?? null) === next) show(chat, stored.get(chat) ?? null);
    throw e;
  }
}

/** Puts a photo on a chat, or on every chat, a little dimmed. As `setWallpaper` when it can't be kept. */
export async function setWallpaperPhoto(chat: string, photo: Bytes): Promise<void> {
  const { owner } = held;
  const name = `${randomUUID()}.jpg`;
  try {
    await photos.keepBytes(name, photo);
    // Somebody else signed in meanwhile: it isn't theirs.
    if (held.owner !== owner) throw new Error('somebody else is signed in');
    const { drawing, colour } = held.chosen.get(chat) ?? held.chosen.get(EVERY_CHAT) ?? DEFAULT_WALLPAPER;
    await setWallpaper(chat, { drawing, colour, photo: { name, dim: 1 } });
  } catch (e) {
    await drop(name);
    throw e;
  }
}

/** Forgets every wallpaper of this person on this device, photos included: they deleted their account. */
export async function forgetWallpapers(owner: string): Promise<void> {
  if (held.owner === owner) set({ ...held, chosen: new Map() });
  // After the writes under way, or one would put back what this takes away.
  const forgotten = writing.then(async () => {
    const all = await readAll(owner);
    if (held.owner === owner) stored = new Map();
    await AsyncStorage.multiRemove(await keysOf(owner));
    await Promise.all(photosIn(all).map(drop));
  });
  writing = forgotten.catch(() => undefined);
  await forgotten;
}
