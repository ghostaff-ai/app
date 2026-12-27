import type { Bytes, DeviceFiles, Place } from './deviceFiles';

// Files the app keeps on this device and nowhere else (deviceFiles.ts), in a browser: in IndexedDB, which keeps them
// across a reload. Where it can't (a private window, no room left), they last as long as the page, and whoever keeps
// them is told.

export type { Bytes, DeviceFiles, Place };

const STORE = 'files';

export function deviceFiles({ database: named }: Place): DeviceFiles {
  const blobs = new Map<string, Blob>();
  const urls = new Map<string, string>();
  let opened: Promise<IDBDatabase> | null = null;

  function database(): Promise<IDBDatabase> {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const ask = indexedDB.open(named, 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore(STORE);
      ask.onsuccess = () => resolve(ask.result);
      ask.onerror = () => reject(ask.error);
      ask.onblocked = () => reject(new Error('blocked'));
    }).catch((e: unknown) => {
      opened = null;
      throw e;
    });
    return opened;
  }

  async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await database();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const ask = work(tx.objectStore(STORE));
      // Once the transaction is over, not the request: only then is it written.
      tx.oncomplete = () => resolve(ask.result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  }

  const files: DeviceFiles = {
    async keepBytes(name, from) {
      blobs.set(name, from.data);
      await run('readwrite', (s) => s.put(from.data, name));
    },
    async openBytes(names) {
      await Promise.all(
        names.map(async (name) => {
          if (blobs.has(name)) return;
          const kept = await run<Blob | undefined>('readonly', (s) => s.get(name)).catch(() => undefined);
          if (kept) blobs.set(name, kept);
        }),
      );
    },
    localUri(name) {
      const blob = blobs.get(name);
      if (!blob) return null;
      const url = urls.get(name) ?? URL.createObjectURL(blob);
      urls.set(name, url);
      return url;
    },
    async readBytes(name) {
      await files.openBytes([name]);
      return blobs.get(name) ?? null;
    },
    async dropBytes(name) {
      const url = urls.get(name);
      if (url) URL.revokeObjectURL(url);
      urls.delete(name);
      blobs.delete(name);
      await run('readwrite', (s) => s.delete(name)).catch(() => undefined);
    },
  };
  return files;
}
