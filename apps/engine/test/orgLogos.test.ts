import type { DocumentPart } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { type LogoStore, logoAccess, removeLogo, setLogo } from '../src/orgLogos';

// A company's logo (orgLogos.ts).

const person = {} as SupabaseClient;
const photo = (name: string, extra: Partial<DocumentPart> = {}): DocumentPart => ({
  type: 'document',
  path: `o1/t1/m1/${name}`,
  mediaType: 'image/jpeg',
  name,
  size: 3,
  ...extra,
});

function store(opts: { refuse?: string; photos?: DocumentPart[] } = {}) {
  const files = new Map<string, Uint8Array>([['orgs/o1/old.jpg', new Uint8Array([9])]]);
  let path: string | null = 'orgs/o1/old.jpg';
  const s: LogoStore = {
    put: async (p, b) => void files.set(p, b),
    remove: async (p) => void files.delete(p),
    setPath: async (_c, _o, p) => {
      if (opts.refuse) throw Object.assign(new Error('refused'), { code: opts.refuse });
      const before = path;
      path = p;
      return before;
    },
    threadPhotos: async () => opts.photos ?? [],
    readFile: async () => new Uint8Array([1, 2, 3]),
  };
  return { s, files, path: () => path };
}

const body = (bytes: number[]) => new Response(new Uint8Array(bytes)).body;

describe("a company's logo", () => {
  it('replaces the one before', async () => {
    const { s, files, path } = store();
    const { logoPath } = await setLogo(s, person, 'o1', { contentType: 'image/jpeg', contentLength: '3', body: body([1, 2, 3]) });
    expect(logoPath).toMatch(/^orgs\/o1\/[0-9a-f-]{36}\.jpg$/);
    expect(path()).toBe(logoPath);
    expect([...files.keys()]).toEqual([logoPath]);
  });

  it('leaves nothing behind when the database refuses', async () => {
    const { s, files } = store({ refuse: '42501' });
    await expect(setLogo(s, person, 'o1', { contentType: 'image/png', contentLength: '3', body: body([1]) })).rejects.toMatchObject({ status: 403 });
    expect([...files.keys()]).toEqual(['orgs/o1/old.jpg']);
  });

  it('takes only images, up to 5 MB', async () => {
    const { s } = store();
    await expect(setLogo(s, person, 'o1', { contentType: 'application/pdf', contentLength: '3', body: body([1]) })).rejects.toMatchObject({ status: 415 });
    await expect(setLogo(s, person, 'o1', { contentType: 'image/png', contentLength: String(6 * 1024 * 1024), body: body([1]) })).rejects.toMatchObject({ status: 413 });
  });

  it('can be taken away', async () => {
    const { s, files, path } = store();
    await removeLogo(s, person, 'o1');
    expect(path()).toBeNull();
    expect(files.size).toBe(0);
  });

  it("comes from a photo of the organisation's sent in the conversation", async () => {
    const { s, path } = store({ photos: [photo('logo.jpg'), photo('doc.pdf', { mediaType: 'application/pdf' }), photo('ajeno.jpg', { path: 'o2/t/m/ajeno.jpg' })] });
    const access = logoAccess(s, person, 'o1', 't1');
    expect(await access.photos()).toEqual(['logo.jpg']);
    await access.use('logo.jpg');
    expect(path()).toMatch(/^orgs\/o1\/.+\.jpg$/);
    await expect(access.use('ajeno.jpg')).rejects.toThrow();
  });
});
