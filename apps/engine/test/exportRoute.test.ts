// GET /exports/:token (export.ts): the link an owner opens in any browser, with no session.

import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { afterRow, type ExportStore, pathPiece, supabaseExportStore } from '../src/export';

const TOKEN = `gex_${'a'.repeat(64)}`;
async function* none(): AsyncIterable<never> {}

function setup(outcome: 'ok' | 'busy' | 'gone') {
  const release = vi.fn(async () => {});
  const open = vi.fn(async () => (outcome === 'ok' ? { outcome, linkId: 'l-1', orgId: 'o-1' } : { outcome }));
  const store = {
    open,
    release,
    organisation: async () => ({ name: 'Panadería', slug: 'panaderia', record_repo: null }),
    rows: none,
    messages: none,
    files: none,
    openFile: async () => none(),
  } as ExportStore;
  const app = createApp({
    store: {} as never,
    vault: {} as never,
    checks: {} as never,
    userFromToken: async () => null,
    chat: {} as never,
    accounts: {} as never,
    actions: {} as never,
    exports: { store, recordFor: async () => null, recordBundle: async () => null },
  });
  return { get: (t = TOKEN, method = 'GET') => app.request(`/exports/${t}`, { method }), release, open };
}

describe('GET /exports/:token', () => {
  it('downloads the ZIP, kept by no cache, and lets the link be opened again once it ends', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { get, release } = setup('ok');
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/zip');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="panaderia-\d{4}-\d\d-\d\d\.zip"$/);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 2).toString()).toBe('PK');
    await vi.waitFor(() => expect(release).toHaveBeenCalledWith('l-1'));
  });

  it('lets it be opened again when whoever was downloading goes away', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { get, release } = setup('ok');
    await (await get()).body!.cancel();
    await vi.waitFor(() => expect(release).toHaveBeenCalledWith('l-1'));
  });

  it('doesn’t spend the link on whoever only asks what is there', async () => {
    const { get, open } = setup('ok');
    expect((await get(TOKEN, 'HEAD')).status).toBe(200);
    expect(open).not.toHaveBeenCalled();
  });

  it('answers 404 for a link that is no longer good, and 409 for one being downloaded', async () => {
    expect((await setup('gone').get()).status).toBe(404);
    expect((await setup('ok').get('nope')).status).toBe(404);
    expect((await setup('busy').get()).status).toBe(409);
  });
});

describe('the export’s pieces', () => {
  it('names files so that any system opens them', () => {
    expect(pathPiece(`Contrato ${'x'.repeat(100)}.pdf`, 'a')).toMatch(/^Contrato x+\.pdf$/);
    expect(pathPiece(`Contrato ${'x'.repeat(100)}.pdf`, 'a')).toHaveLength(80);
    expect([pathPiece('CON', 'a'), pathPiece('aux.txt', 'a'), pathPiece('Consejo', 'a')]).toEqual(['_CON', '_aux.txt', 'Consejo']);
    expect([pathPiece('../..', 'a'), pathPiece(' a/b:c? ', 'a')]).toEqual(['a', 'a b c']);
  });

  it('reads on from a row by all its key', () => {
    expect(afterRow(['id'], { id: 'x' })).toBe('id.gt."x"');
    expect(afterRow(['a', 'b'], { a: 'x"', b: 2 })).toBe('a.gt."x\\"",and(a.eq."x\\"",b.gt."2")');
  });

  it('outlives storage hanging up on a file nobody is reading', async () => {
    const hungUp = new ReadableStream({ start: (c) => void setTimeout(() => c.error(new Error('other side closed')), 5) });
    const admin = { storage: { from: () => ({ download: () => ({ asStream: async () => ({ data: hungUp, error: null }) }) }) } };
    await supabaseExportStore(admin as never).openFile({ bucket: 'documents', name: 'x' });
    // Vitest fails the run on an uncaught error.
    await new Promise((r) => setTimeout(r, 30));
  });
});
