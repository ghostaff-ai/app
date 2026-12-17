import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { groupRecordFolder, recordFilePath, recordFolder, recordSize } from '../src';
import { keyKnowledge, listRecordFolder, readRecordFile, recentLearning, recordSummary } from '../src/services';

// «Cerebro» (agent-memory.md decisions 9–13): the whole record, read-only, and what the memory learned last.

/** A real supabase-js client answering each table from `answers`, recording what it was sent. */
function fakeClient(answers: Record<string, (url: URL, headers: Headers) => { body: unknown; headers?: Record<string, string> }>) {
  const sent: { name: string; url: URL; headers: Headers; method: string }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const name = url.pathname.replace(/^\/rest\/v1\//, '');
    const headers = new Headers(init?.headers);
    sent.push({ name, url, headers, method: init?.method ?? 'GET' });
    const answer = answers[name]!(url, headers);
    return new Response(JSON.stringify(answer.body), { status: 200, headers: { 'Content-Type': 'application/json', ...answer.headers } });
  };
  return { client: createClient('http://supabase.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } }), sent };
}

const row = (path: string, size = 10, updatedAt = '2026-12-01T00:00:00Z') => ({ path, size, updatedAt });

describe('a folder of the record', () => {
  it('lists its files and subfolders, folders first, each folder with its files, size and latest change', () => {
    const rows = [
      row('marketing/organico.md', 100, '2026-12-10T00:00:00Z'),
      row('marketing/datos/a.yaml', 20, '2026-12-12T00:00:00Z'),
      row('marketing/datos/sub/b.yaml', 30, '2026-12-11T00:00:00Z'),
      row('marketing/logo.png', 5000),
      row('marketingo/no.md'),
    ];
    expect(groupRecordFolder('marketing/', rows, new Set(['marketing/logo.png']))).toEqual([
      { name: 'datos', folder: true, files: 2, size: 50, updatedAt: '2026-12-12T00:00:00Z', hasText: true },
      { name: 'logo.png', folder: false, files: 1, size: 5000, updatedAt: '2026-12-01T00:00:00Z', hasText: false },
      { name: 'organico.md', folder: false, files: 1, size: 100, updatedAt: '2026-12-10T00:00:00Z', hasText: true },
    ]);
  });

  it('marks a folder holding a file without text, and keeps a file and a folder of the same name apart', () => {
    const rows = [row('a/x.bin'), row('a/y.md'), row('a')];
    expect(groupRecordFolder('', rows, new Set(['a/x.bin']))).toEqual([
      { name: 'a', folder: true, files: 2, size: 20, updatedAt: '2026-12-01T00:00:00Z', hasText: false },
      { name: 'a', folder: false, files: 1, size: 10, updatedAt: '2026-12-01T00:00:00Z', hasText: true },
    ]);
  });

  it('reads folders and files from a route, refusing what climbs out or hides', () => {
    expect(recordFolder('')).toBe('');
    expect(recordFolder('/marketing/datos/')).toBe('marketing/datos/');
    expect(recordFolder('a/../b')).toBeNull();
    expect(recordFolder('.git')).toBeNull();
    expect(recordFilePath('marketing/organico.md')).toBe('marketing/organico.md');
    expect(recordFilePath('')).toBeNull();
    expect(recordFilePath('a/')).toBeNull();
    expect(recordFilePath('../x')).toBeNull();
    expect(recordFilePath('x'.repeat(1025))).toBeNull();
  });

  it('says a size the way a person reads it', () => {
    expect(recordSize(820)).toBe('820 B');
    expect(recordSize(12 * 1024)).toBe('12 KB');
    expect(recordSize(3.4 * 1024 * 1024)).toBe('3,4 MB');
  });

  it('reads every page under the folder, escaping it for LIKE, and groups the files with those kept without text', async () => {
    const all = Array.from({ length: 1001 }, (_, i) => ({ path: `a_b/f${String(i).padStart(4, '0')}.md`, size: 1, updated_at: '2026-12-01T00:00:00Z' }));
    const { client, sent } = fakeClient({
      record_files: (url) => {
        const binaries = url.searchParams.get('content') === 'is.null';
        if (binaries) return { body: [{ path: 'a_b/f0000.md' }] };
        const from = Number(url.searchParams.get('offset') ?? 0);
        return { body: all.slice(from, from + Number(url.searchParams.get('limit'))) };
      },
    });
    const entries = await listRecordFolder(client, 'o', 'a_b/');
    expect(entries).toHaveLength(1001);
    expect(entries[0]).toEqual({ name: 'f0000.md', folder: false, files: 1, size: 1, updatedAt: '2026-12-01T00:00:00Z', hasText: false });
    const listing = sent.filter((s) => s.url.searchParams.get('content') !== 'is.null');
    expect(listing.map((s) => [s.url.searchParams.get('offset'), s.url.searchParams.get('limit')])).toEqual([['0', '1000'], ['1000', '1000']]);
    expect(listing[0]!.url.searchParams.get('org_id')).toBe('eq.o');
    expect(listing[0]!.url.searchParams.get('path')).toBe('like.a\\_b/%');
  });

  it('reads the root without filtering by path', async () => {
    const { client, sent } = fakeClient({ record_files: () => ({ body: [] }) });
    expect(await listRecordFolder(client, 'o', '')).toEqual([]);
    expect(sent.every((s) => !s.url.searchParams.has('path'))).toBe(true);
  });

  it('reads the list of what the team should know, null until the main agent makes it (decision 18)', async () => {
    const text = '# Lo que hay que saber de la empresa\n\nRevisado: 2026-12-17\n\n## Cómo facturáis\nPor qué: x\nEstado: falta\n';
    const made = fakeClient({ record_files: () => ({ body: { path: 'memoria/empresa/lo-que-hay-que-saber.md', content: text, size: '90', updated_at: 't', updated_by: 'Dirección' } }) });
    expect(await keyKnowledge(made.client, 'o')).toEqual({ reviewedOn: '2026-12-17', lastChange: null, items: [{ title: 'Cómo facturáis', reason: 'x', known: false, files: [] }] });
    expect(made.sent[0]!.url.searchParams.get('path')).toBe('eq.memoria/empresa/lo-que-hay-que-saber.md');
    expect(made.sent[0]!.url.searchParams.get('org_id')).toBe('eq.o');
    expect(await keyKnowledge(fakeClient({ record_files: () => ({ body: null }) }).client, 'o')).toBeNull();
  });

  it('opens one file, null text for a binary, null when it is not there', async () => {
    const { client, sent } = fakeClient({
      record_files: (url) => ({
        body: url.searchParams.get('path') === 'eq.logo.png' ? { path: 'logo.png', content: null, size: '5000', updated_at: 't', updated_by: null } : null,
      }),
    });
    expect(await readRecordFile(client, 'o', 'logo.png')).toEqual({ path: 'logo.png', content: null, size: 5000, updatedAt: 't', updatedBy: null });
    expect(await readRecordFile(client, 'o', 'nada.md')).toBeNull();
    expect(sent[0]!.url.searchParams.get('org_id')).toBe('eq.o');
  });
});

describe('what the memory learned last', () => {
  it('names each change with the store it opens in, leaving out agents the person can\'t see', async () => {
    const { client, sent } = fakeClient({
      record_files: () => ({
        body: [
          { path: 'memoria/agentes/producto/lecciones.md', updated_at: '2026-12-17T10:00:00Z', updated_by: 'Producto (por Jaime)' },
          { path: 'memoria/empresa/empresa/modelo-de-negocio.md', updated_at: '2026-12-16T10:00:00Z', updated_by: 'Dirección (por Jaime)' },
          { path: 'memoria/agentes/oculto/nota.md', updated_at: '2026-12-15T10:00:00Z', updated_by: null },
          { path: 'memoria/otra/cosa.md', updated_at: '2026-12-14T10:00:00Z', updated_by: null },
          { path: 'memoria/agentes/seo/como-moverme.md', updated_at: '2026-12-13T10:00:00Z', updated_by: null },
        ],
      }),
      agents: () => ({ body: [{ id: 'a-prod', name: 'Producto', slug: 'producto' }, { id: 'a-seo', name: 'SEO', slug: 'seo' }, { id: 'a-x', name: 'Sin slug', slug: null }] }),
    });
    expect(await recentLearning(client, 'o', 2)).toEqual([
      { path: 'lecciones.md', store: { agentId: 'a-prod', agentName: 'Producto' }, updatedAt: '2026-12-17T10:00:00Z', updatedBy: 'Producto (por Jaime)' },
      { path: 'empresa/modelo-de-negocio.md', store: { orgId: 'o' }, updatedAt: '2026-12-16T10:00:00Z', updatedBy: 'Dirección (por Jaime)' },
    ]);
    const files = sent.find((s) => s.name === 'record_files')!.url.searchParams;
    expect(files.get('path')).toBe('like.memoria/%');
    expect(files.get('order')).toBe('updated_at.desc');
    expect(files.get('content')).toBe('not.is.null');
    expect(sent.find((s) => s.name === 'agents')!.url.searchParams.get('org_id')).toBe('eq.o');
  });

  it('skips the hidden agent\'s file and still fills up to the limit', async () => {
    const { client } = fakeClient({
      record_files: () => ({
        body: [
          { path: 'memoria/agentes/oculto/nota.md', updated_at: '3', updated_by: null },
          { path: 'memoria/agentes/seo/como-moverme.md', updated_at: '2', updated_by: null },
        ],
      }),
      agents: () => ({ body: [{ id: 'a-seo', name: 'SEO', slug: 'seo' }] }),
    });
    expect((await recentLearning(client, 'o', 1)).map((e) => e.path)).toEqual(['como-moverme.md']);
  });
});

describe('how much the record holds', () => {
  it('counts every file and those changed in the last 7 days', async () => {
    const now = new Date('2026-12-17T12:00:00Z');
    const { client, sent } = fakeClient({
      record_files: (url) => ({ body: [], headers: { 'Content-Range': url.searchParams.has('updated_at') ? '*/12' : '*/741' } }),
    });
    expect(await recordSummary(client, 'o', now)).toEqual({ files: 741, changedThisWeek: 12 });
    const week = sent.find((s) => s.url.searchParams.has('updated_at'))!;
    expect(week.url.searchParams.get('updated_at')).toBe('gte.2026-12-10T12:00:00.000Z');
    expect(week.method).toBe('HEAD');
    expect(sent.every((s) => s.url.searchParams.get('org_id') === 'eq.o')).toBe(true);
  });
});
