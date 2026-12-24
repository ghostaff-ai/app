import { Directory, File, Paths } from 'expo-file-system';

// The bytes of what waits to be sent (sendQueue.ts), on a phone: a file each, copied when it is sent, so it is still
// there after the app closes and the picker's or the recorder's own copy goes. The web's are in queueFiles.web.ts.

/** Bytes to keep: `file` is where they are on the phone, when they are a file already. */
export interface Bytes {
  data: Blob;
  file?: string;
}

/** What could not be written: it can still go while the app is open. */
const loose = new Map<string, Bytes>();

const folder = () => new Directory(Paths.document, 'send-queue');
// Worked out each time, never kept: iOS moves the app's folder when it updates.
const fileOf = (name: string) => new File(folder(), name);

/** Copies them; rejects when it can't (no room, no file to copy), and then they last as long as the app is open. */
export async function keepBytes(name: string, from: Bytes): Promise<void> {
  loose.set(name, from);
  if (!from.file) throw new Error('nothing to copy');
  folder().create({ intermediates: true, idempotent: true });
  await new File(from.file).copy(fileOf(name));
  loose.delete(name);
}

/** Reads what an earlier session kept, for `localUri` to answer at once. A phone's files need nothing. */
export async function openBytes(_names: string[]): Promise<void> {}

/** Where to draw or play them from; null when there is nowhere. */
export const localUri = (name: string): string | null => {
  const only = loose.get(name);
  return only ? (only.file ?? null) : fileOf(name).uri;
};

/** The bytes, to send; null when they are gone. */
export async function readBytes(name: string): Promise<Blob | null> {
  const only = loose.get(name);
  if (only) return only.data;
  if (!fileOf(name).exists) return null;
  return (await fetch(fileOf(name).uri)).blob();
}

export async function dropBytes(name: string): Promise<void> {
  loose.delete(name);
  const file = fileOf(name);
  if (file.exists) file.delete();
}
