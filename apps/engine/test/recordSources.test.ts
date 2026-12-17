import { describe, expect, it } from 'vitest';
import { citeSources, MISSING_MAX } from '../src/recordSources';

const ORG = '10000000-0000-0000-0000-000000000001';
const HELD = new Set(['README.md', 'contabilidad/2026.beancount', 'memoria/empresa/clientes.md']);

function reader(opts: { fail?: boolean } = {}) {
  const asked: Array<{ orgId: string; paths: string[] }> = [];
  return {
    asked,
    async existing(orgId: string, paths: string[]) {
      asked.push({ orgId, paths });
      if (opts.fail) throw new Error('db down');
      return paths.filter((p) => HELD.has(p));
    },
  };
}

describe("an answer's sources from the record (agent-memory.md decision 17)", () => {
  it('keeps the paths the copy holds, cleaned and once each, and drops the rest telling the model', async () => {
    const r = reader();
    const got = await citeSources(r, ORG, { archivos: ['/contabilidad/2026.beancount', 'contabilidad/2026.beancount', 'inventado.md', 'README.md'] }, undefined);
    expect(got.part).toEqual({ type: 'sources', paths: ['contabilidad/2026.beancount', 'README.md'] });
    expect(got.outcome).toMatchObject({ isError: false, content: expect.stringContaining('inventado.md') });
    expect(r.asked).toEqual([{ orgId: ORG, paths: ['contabilidad/2026.beancount', 'inventado.md', 'README.md'] }]);
  });

  it('says what the record does not hold, with no file at all', async () => {
    const r = reader();
    const got = await citeSources(r, ORG, { falta: ' Cómo facturáis\n a los clientes ' }, undefined);
    expect(got.part).toEqual({ type: 'sources', paths: [], missing: 'Cómo facturáis a los clientes' });
    expect(r.asked).toEqual([]);
    const long = await citeSources(r, ORG, { falta: 'x'.repeat(MISSING_MAX + 50) }, undefined);
    expect(long.part?.missing).toHaveLength(MISSING_MAX);
    const emoji = await citeSources(r, ORG, { falta: '😀'.repeat(MISSING_MAX + 1) }, undefined);
    expect([...emoji.part!.missing!]).toHaveLength(MISSING_MAX);
  });

  it('refuses a call with only paths the record does not hold, so the model looks them up', async () => {
    const got = await citeSources(reader(), ORG, { archivos: ['inventado.md'] }, undefined);
    expect(got.part).toBeUndefined();
    expect(got.outcome).toMatchObject({ isError: true, content: expect.stringContaining('buscar_en_registro') });
  });

  it('refuses a second call, a path climbing out, too many paths, wrong shapes and an empty call', async () => {
    const r = reader();
    const already = { type: 'sources' as const, paths: ['README.md'] };
    expect((await citeSources(r, ORG, { archivos: ['README.md'] }, already)).outcome).toMatchObject({ isError: true, content: expect.stringContaining('una vez por mensaje') });
    expect((await citeSources(r, ORG, { archivos: ['../otra/secreto.md'] }, undefined)).outcome).toMatchObject({ isError: true, content: expect.stringContaining('..') });
    expect((await citeSources(r, ORG, { archivos: Array.from({ length: 9 }, (_, i) => `f${i}.md`) }, undefined)).outcome.isError).toBe(true);
    expect((await citeSources(r, ORG, { archivos: 'README.md' }, undefined)).outcome.isError).toBe(true);
    expect((await citeSources(r, ORG, { archivos: [7] }, undefined)).outcome.isError).toBe(true);
    expect((await citeSources(r, ORG, { falta: 3 }, undefined)).outcome.isError).toBe(true);
    expect((await citeSources(r, ORG, { archivos: [], falta: '  ' }, undefined)).outcome.isError).toBe(true);
    expect((await citeSources(r, ORG, null, undefined)).outcome.isError).toBe(true);
    expect(r.asked).toEqual([]);
  });

  it('shows nothing when the copy cannot be checked, rather than unchecked paths', async () => {
    const got = await citeSources(reader({ fail: true }), ORG, { archivos: ['README.md'] }, undefined);
    expect(got.part).toBeUndefined();
    expect(got.outcome.isError).toBe(true);
  });
});
