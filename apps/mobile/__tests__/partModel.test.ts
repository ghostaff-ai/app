// A worn part's model on a phone (partModel.native.ts, ghost-creator.md): downloaded once from the public bucket and
// kept, never read while cut halfway.
import type { GhostPart } from '@ghostaff/shared';
import { partModelUri } from '@/lib/team/partModel';

// The phone's files, in memory: path → size.
const mockDisk = new Map<string, number>();
const mockDownloads: string[] = [];
let mockServed = 0;

jest.mock('expo-file-system', () => {
  const join = (dir: { uri: string } | string, name?: string) => (typeof dir === 'string' ? dir : `${dir.uri}/${name}`);
  class Directory {
    uri: string;
    constructor(base: { uri: string } | string, name?: string) {
      this.uri = join(base, name);
    }
    create() {}
  }
  class File {
    uri: string;
    constructor(dir: { uri: string } | string, name?: string) {
      this.uri = join(dir, name);
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    get size() {
      return mockDisk.get(this.uri) ?? null;
    }
    delete() {
      mockDisk.delete(this.uri);
    }
    move(to: File) {
      mockDisk.set(to.uri, mockDisk.get(this.uri)!);
      mockDisk.delete(this.uri);
      this.uri = to.uri;
    }
    static async downloadFileAsync(url: string, to: File) {
      mockDownloads.push(url);
      mockDisk.set(to.uri, mockServed);
      return new File(to.uri);
    }
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    ghostPartUrl: (_c: unknown, p: GhostPart) => `https://store.example/ghost-parts/${p.model}`,
  }),
);

const beret: GhostPart = { part: 'beret', slot: 'head', name: 'Boina', model: 'beret-1543173a7854.glb', bytes: 166316, picture: null };
const kept = 'file:///cache/ghost-parts/beret-1543173a7854.glb';

describe('a worn part on a phone', () => {
  beforeEach(() => {
    mockDisk.clear();
    mockDownloads.length = 0;
    mockServed = beret.bytes;
  });

  it('is downloaded the first time, then read from the phone', async () => {
    expect(await partModelUri(beret)).toBe(kept);
    expect(await partModelUri(beret)).toBe(kept);
    expect(mockDownloads).toEqual(['https://store.example/ghost-parts/beret-1543173a7854.glb']);
    expect([...mockDisk]).toEqual([[kept, beret.bytes]]);
  });

  it('is never kept cut: a download of another size is thrown away and said', async () => {
    mockServed = 1000;
    await expect(partModelUri(beret)).rejects.toThrow('the beret model came cut: 1000 of 166316 bytes');
    expect([...mockDisk]).toEqual([]);
    mockServed = beret.bytes;
    expect(await partModelUri(beret)).toBe(kept);
  });

  it('downloads again a kept copy of another size', async () => {
    mockDisk.set(kept, 12);
    expect(await partModelUri(beret)).toBe(kept);
    expect(mockDownloads).toHaveLength(1);
    expect(mockDisk.get(kept)).toBe(beret.bytes);
  });
});
