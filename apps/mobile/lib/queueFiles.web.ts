import type { Bytes } from './queueFiles';

// The bytes of what waits to be sent (sendQueue.ts), in a browser: in IndexedDB, which keeps them across a reload.
// Where it can't (a private window, no room left), they last as long as the page, and the queue says so.

export type { Bytes };

const STORE = 'files';
const blobs = new Map<string, Blob>();
const urls = new Map<string, string>();
let opened: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const ask = indexedDB.open('ghostaff.sendQueue', 1);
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

/** Writes them; rejects when the browser won't, and then they last as long as the page. */
export async function keepBytes(name: string, from: Bytes): Promise<void> {
  blobs.set(name, from.data);
  await run('readwrite', (s) => s.put(from.data, name));
}

/** Reads what an earlier page kept, for `localUri` to answer at once. */
export async function openBytes(names: string[]): Promise<void> {
  await Promise.all(
    names.map(async (name) => {
      if (blobs.has(name)) return;
      const kept = await run<Blob | undefined>('readonly', (s) => s.get(name)).catch(() => undefined);
      if (kept) blobs.set(name, kept);
    }),
  );
}

/** Where to draw or play them from; null when they aren't here. */
export function localUri(name: string): string | null {
  const blob = blobs.get(name);
  if (!blob) return null;
  const url = urls.get(name) ?? URL.createObjectURL(blob);
  urls.set(name, url);
  return url;
}

/** The bytes, to send; null when they are gone. */
export async function readBytes(name: string): Promise<Blob | null> {
  await openBytes([name]);
  return blobs.get(name) ?? null;
}

export async function dropBytes(name: string): Promise<void> {
  const url = urls.get(name);
  if (url) URL.revokeObjectURL(url);
  urls.delete(name);
  blobs.delete(name);
  await run('readwrite', (s) => s.delete(name)).catch(() => undefined);
}
