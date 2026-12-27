import { Directory, File, Paths } from 'expo-file-system';

// Files the app keeps on this device and nowhere else, on a phone: what waits to be sent (sendQueue.ts) and the photos
// chosen as a chat's wallpaper (wallpaperStore.ts), each in a folder of its own. A file each, copied when it is kept, so
// it is still there after the app closes and the picker's or the recorder's own copy goes. The web's are in
// deviceFiles.web.ts.

/** Bytes to keep: `file` is where they are on the phone, when they are a file already. */
export interface Bytes {
  data: Blob;
  file?: string;
}

/** Where one kind of file is kept: a folder on a phone, a database in a browser. Neither name can change: what is there would be lost. */
export interface Place {
  folder: string;
  database: string;
}

export interface DeviceFiles {
  /** Copies them; rejects when it can't (no room, no file to copy), and then they last as long as the app is open. */
  keepBytes(name: string, from: Bytes): Promise<void>;
  /** Reads what an earlier session kept, for `localUri` to answer at once. */
  openBytes(names: string[]): Promise<void>;
  /** Where to draw or play them from; null when there is nowhere. */
  localUri(name: string): string | null;
  /** The bytes; null when they are gone. */
  readBytes(name: string): Promise<Blob | null>;
  dropBytes(name: string): Promise<void>;
}

export function deviceFiles({ folder: named }: Place): DeviceFiles {
  /** What could not be written: it can still be used while the app is open. */
  const loose = new Map<string, Bytes>();
  const folder = () => new Directory(Paths.document, named);
  // Worked out each time, never kept: iOS moves the app's folder when it updates.
  const fileOf = (name: string) => new File(folder(), name);

  return {
    async keepBytes(name, from) {
      loose.set(name, from);
      if (!from.file) throw new Error('nothing to copy');
      folder().create({ intermediates: true, idempotent: true });
      await new File(from.file).copy(fileOf(name));
      loose.delete(name);
    },
    // A phone's files need nothing.
    async openBytes() {},
    localUri(name) {
      const only = loose.get(name);
      return only ? (only.file ?? null) : fileOf(name).uri;
    },
    async readBytes(name) {
      const only = loose.get(name);
      if (only) return only.data;
      if (!fileOf(name).exists) return null;
      return (await fetch(fileOf(name).uri)).blob();
    },
    async dropBytes(name) {
      loose.delete(name);
      const file = fileOf(name);
      if (file.exists) file.delete();
    },
  };
}
