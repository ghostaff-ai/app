// What the web keeps of a photo, a file or a voice note until it goes: in IndexedDB, so it survives a reload; and where
// the browser won't, as long as the page, told to the queue so it can say so.
import type { DeviceFiles } from '@/lib/deviceFiles';

type Web = DeviceFiles;

/** As much of IndexedDB as the module uses: what is put stays in `disk` for the next page. */
const disk = new Map<string, unknown>();
let full = false;
const later = (o: Record<string, unknown>, handler: string) => queueMicrotask(() => (o[handler] as (() => void) | undefined)?.());
const db = {
  createObjectStore: () => {},
  transaction: () => {
    const tx: Record<string, unknown> = { error: new Error('quota') };
    const done = (result?: unknown) => (later(tx, full ? 'onabort' : 'oncomplete'), { result });
    tx.objectStore = () => ({
      put: (value: unknown, key: string) => (full || disk.set(key, value), done()),
      get: (key: string) => done(disk.get(key)),
      delete: (key: string) => (disk.delete(key), done()),
    });
    return tx;
  },
};
const open = () => {
  const ask = { result: db };
  later(ask, 'onsuccess');
  return ask;
};

/** The module as a page just loaded has it. */
const page = (): Web => {
  let web!: Web;
  jest.isolateModules(() => {
    web = require('../lib/deviceFiles.web').deviceFiles({ folder: 'things', database: 'ghostaff.things' });
  });
  return web;
};

const revoke = jest.fn();
beforeEach(() => {
  disk.clear();
  full = false;
  revoke.mockClear();
  Object.assign(globalThis, { indexedDB: { open } });
  let n = 0;
  URL.createObjectURL = () => `blob:${++n}`;
  URL.revokeObjectURL = revoke;
});

it('keeps them across a reload, to draw and to send', async () => {
  const photo = new Blob(['foto']);
  await page().keepBytes('n1.jpg', { data: photo });
  const again = page();
  expect(again.localUri('n1.jpg')).toBeNull();
  await again.openBytes(['n1.jpg', 'gone.jpg']);
  expect(again.localUri('n1.jpg')).toBe('blob:1');
  expect(again.localUri('n1.jpg')).toBe('blob:1'); // one link, not one a render
  expect(await again.readBytes('n1.jpg')).toBe(photo);
  expect(await again.readBytes('gone.jpg')).toBeNull();
});

it('forgets them once sent, and lets their link go', async () => {
  const web = page();
  await web.keepBytes('n1.jpg', { data: new Blob(['foto']) });
  web.localUri('n1.jpg');
  await web.dropBytes('n1.jpg');
  expect(revoke).toHaveBeenCalledWith('blob:1');
  expect(disk.size).toBe(0);
  expect(await web.readBytes('n1.jpg')).toBeNull();
});

it('says so when the browser won’t keep them, and still has them for this page', async () => {
  full = true;
  const web = page();
  const photo = new Blob(['foto']);
  await expect(web.keepBytes('n1.jpg', { data: photo })).rejects.toThrow('quota');
  expect(await web.readBytes('n1.jpg')).toBe(photo);
});
