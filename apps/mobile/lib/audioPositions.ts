import AsyncStorage from '@react-native-async-storage/async-storage';

// Where each audio of the chats was left (Álvaro, 2026-12-12): close the chat or
// the app mid-audio, even with the app killed while it played in the background,
// and opening that chat again shows the audio where it was and goes on from
// there. Kept on the phone (the browser's storage on the web) under one key, by
// the audio's path, newest last, the last MAX_KEPT only; an audio heard to the
// end forgets its place.

const KEY = 'ghostaff.audio-positions';
/** How many audios keep their place: older ones start over, as before. */
export const MAX_KEPT = 50;

async function read(): Promise<Map<string, number>> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(list)) return new Map();
    return new Map(list.filter((e): e is [string, number] => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number' && e[1] > 0));
  } catch {
    // Unreadable (storage refused, a value from nowhere): every audio starts at its beginning, as before.
    return new Map();
  }
}

/** Changes run one after another, each reading what the last one wrote, so none is lost. */
let queue: Promise<void> = Promise.resolve();
function change(edit: (map: Map<string, number>) => boolean): Promise<void> {
  queue = queue.then(async () => {
    const map = await read();
    if (!edit(map)) return;
    await AsyncStorage.setItem(KEY, JSON.stringify([...map.entries()])).catch(() => {});
  });
  return queue;
}

/** Where `path` was left, in seconds; null when it starts at its beginning. */
export async function loadPosition(path: string): Promise<number | null> {
  await queue;
  return (await read()).get(path) ?? null;
}

/** `path` is at `seconds`: kept as the newest, the oldest dropped past MAX_KEPT. At its very start, it is forgotten. */
export function savePosition(path: string, seconds: number): Promise<void> {
  if (!(seconds > 0)) return clearPosition(path);
  return change((map) => {
    map.delete(path);
    map.set(path, seconds);
    for (const oldest of [...map.keys()].slice(0, Math.max(0, map.size - MAX_KEPT))) map.delete(oldest);
    return true;
  });
}

/** `path` was heard to the end: next time it starts over. */
export function clearPosition(path: string): Promise<void> {
  return change((map) => map.delete(path));
}
