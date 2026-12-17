import { describe, expect, it, vi } from 'vitest';
import { cutLines, READ_BUDGET, type RecordEntry, type RecordReader, recordTools, sizeOf } from '../src/recordTools';

const ORG = '10000000-0000-0000-0000-000000000001';
const DAY = '2026-12-01T10:00:00Z';

/** A copy of one organisation's record in memory, keeping what each call asked. */
function fakeReader(files: Record<string, string | null>, opts: { fail?: boolean } = {}) {
  const calls: Array<{ fn: string; orgId: string; args: unknown[] }> = [];
  const reader: RecordReader = {
    async listFolder(orgId, folder, max) {
      calls.push({ fn: 'list', orgId, args: [folder, max] });
      if (opts.fail) throw new Error('db down: secret-ish detail');
      const byName = new Map<string, RecordEntry>();
      for (const [path, content] of Object.entries(files)) {
        if (!path.startsWith(folder)) continue;
        const rest = path.slice(folder.length);
        const slash = rest.indexOf('/');
        const name = slash < 0 ? rest : rest.slice(0, slash);
        const size = content === null ? 5_000_000 : content.length;
        const was = byName.get(`${slash >= 0}:${name}`);
        byName.set(`${slash >= 0}:${name}`, {
          name,
          folder: slash >= 0,
          files: (was?.files ?? 0) + 1,
          size: (was?.size ?? 0) + size,
          updatedAt: DAY,
          hasText: (was?.hasText ?? true) && content !== null,
        });
      }
      return [...byName.values()].sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name)).slice(0, max);
    },
    async readFile(orgId, path) {
      calls.push({ fn: 'read', orgId, args: [path] });
      if (!(path in files)) return null;
      const content = files[path]!;
      return { content, size: content === null ? 5_000_000 : content.length, updatedAt: DAY };
    },
    async search(orgId, needle, folder, max) {
      calls.push({ fn: 'search', orgId, args: [needle, folder, max] });
      const out: Array<{ path: string; lineNo: number; line: string }> = [];
      for (const [path, content] of Object.entries(files)) {
        if (!path.startsWith(folder) || content === null) continue;
        content.split('\n').forEach((line, i) => {
          if (line.toLowerCase().includes(needle.toLowerCase())) out.push({ path, lineNo: i + 1, line });
        });
      }
      return out.slice(0, max);
    },
    async existing(orgId, paths) {
      calls.push({ fn: 'existing', orgId, args: [paths] });
      if (opts.fail) throw new Error('db down: secret-ish detail');
      return paths.filter((p) => p in files);
    },
  };
  return { reader, calls };
}

const RECORD = {
  'README.md': 'La panadería.\n',
  'contabilidad/2026.beancount': '2026-11-01 * "GCP" "Noviembre"\n  Gastos:Nube  41,20 EUR\n2026-11-03 * "Harina"\n',
  'contabilidad/facturas/acme.md': 'Factura de Acme.\n',
  'marca/logo.png': null,
};

describe('sizes and cuts', () => {
  it('says sizes as a person reads them', () => {
    expect(sizeOf(820)).toBe('820 B');
    expect(sizeOf(12 * 1024)).toBe('12 KB');
    expect(sizeOf(1.25 * 1024 * 1024)).toBe('1,3 MB');
  });

  it('cuts a text on a line end at the budget, and a single long line inside it', () => {
    expect(cutLines('a\nb\nc\n', 1, null)).toEqual({ text: 'a\nb\nc', first: 1, last: 3, total: 3, cutInLine: false });
    expect(cutLines('aaaa\nbbbb\ncccc', 1, null, 10)).toMatchObject({ text: 'aaaa\nbbbb', last: 2, total: 3 });
    expect(cutLines('a\nb\nc', 2, 2)).toMatchObject({ text: 'b', first: 2, last: 2 });
    expect(cutLines('x'.repeat(50), 1, null, 10)).toMatchObject({ text: 'x'.repeat(10), last: 1, cutInLine: true });
  });
});

describe('the record tools (every-agent-answers-in-chat.md PR 3)', () => {
  it('are three read-only tools that need no approval', () => {
    const t = recordTools(fakeReader(RECORD).reader, { orgId: ORG, deep: false });
    expect(t.specs.map((s) => s.name)).toEqual(['listar_registro', 'leer_registro', 'buscar_en_registro']);
    for (const s of t.specs) expect(t.writes(s.name, {})).toBe(false);
    expect(t.writes('otra', {})).toBe(true);
  });

  it('lists a folder one level deep, folders first, files without text marked', async () => {
    const { reader, calls } = fakeReader(RECORD);
    const t = recordTools(reader, { orgId: ORG, deep: false });
    const root = await t.run('listar_registro', {});
    expect(root.isError).toBe(false);
    expect(root.content).toBe(
      [
        'La raíz del registro:',
        '- contabilidad/ (2 ficheros, 95 B, el último cambio el 1 dic 2026)',
        '- marca/ (1 fichero, 4,8 MB, el último cambio el 1 dic 2026)',
        '- README.md (14 B, cambiado el 1 dic 2026)',
      ].join('\n'),
    );
    const marca = await t.run('listar_registro', { carpeta: '/marca/' });
    expect(marca.content).toContain('- marca/logo.png (4,8 MB, cambiado el 1 dic 2026), sin texto en la copia');
    expect(calls.map((c) => [c.orgId, c.args[0]])).toEqual([
      [ORG, ''],
      [ORG, 'marca/'],
    ]);
    expect((await t.run('listar_registro', { carpeta: 'no-existe' })).content).toContain('No hay nada en `no-existe/`');
  });

  it('reads a file whole when it fits, and says where to read on when it does not', async () => {
    const long = Array.from({ length: 4000 }, (_, i) => `línea ${i + 1} ${'x'.repeat(20)}`).join('\n');
    const t = recordTools(fakeReader({ ...RECORD, 'largo.txt': long }).reader, { orgId: ORG, deep: false });
    const whole = await t.run('leer_registro', { ruta: 'contabilidad/2026.beancount' });
    expect(whole.content).toBe('`contabilidad/2026.beancount` (78 B, cambiado el 1 dic 2026), entero:\n2026-11-01 * "GCP" "Noviembre"\n  Gastos:Nube  41,20 EUR\n2026-11-03 * "Harina"');
    const first = await t.run('leer_registro', { ruta: 'largo.txt' });
    expect(first.content.length).toBeLessThan(READ_BUDGET + 300);
    const next = /léela con desde=(\d+)/.exec(first.content)?.[1];
    expect(Number(next)).toBeGreaterThan(1);
    expect(first.content).toMatch(new RegExp(`líneas 1–${Number(next) - 1} de 4000:`));
    const rest = await t.run('leer_registro', { ruta: 'largo.txt', desde: Number(next) });
    expect(rest.content).toContain(`línea ${next} x`);
    const some = await t.run('leer_registro', { ruta: 'largo.txt', desde: 10, hasta: 12 });
    expect(some.content).toBe(`\`largo.txt\` (${(long.length / 1024).toFixed(0)} KB, cambiado el 1 dic 2026), líneas 10–12 de 4000:\nlínea 10 ${'x'.repeat(20)}\nlínea 11 ${'x'.repeat(20)}\nlínea 12 ${'x'.repeat(20)}`);
    expect((await t.run('leer_registro', { ruta: 'largo.txt', desde: 5000 })).content).toContain('tiene 4000 líneas: no hay línea 5000');
  });

  it('says a file without text in the copy needs deep work, when the agent has it', async () => {
    const shallow = recordTools(fakeReader(RECORD).reader, { orgId: ORG, deep: false });
    expect((await shallow.run('leer_registro', { ruta: 'marca/logo.png' })).content).toContain('desde aquí no se puede leer');
    const deep = recordTools(fakeReader(RECORD).reader, { orgId: ORG, deep: true });
    expect((await deep.run('leer_registro', { ruta: 'marca/logo.png' })).content).toContain('usa trabajar_a_fondo');
    expect((await deep.run('leer_registro', { ruta: 'no/esta.md' })).content).toContain('No existe el fichero `no/esta.md`');
  });

  it('searches the lines holding a text, with file and line number', async () => {
    const { reader, calls } = fakeReader(RECORD);
    const t = recordTools(reader, { orgId: ORG, deep: false });
    const found = await t.run('buscar_en_registro', { texto: ' gcp ' });
    expect(found.content).toBe('1 línea en el registro con «gcp» (fichero:línea):\ncontabilidad/2026.beancount:1: 2026-11-01 * "GCP" "Noviembre"');
    await t.run('buscar_en_registro', { texto: 'acme', carpeta: 'contabilidad/facturas' });
    expect(calls.at(-1)).toMatchObject({ orgId: ORG, args: ['acme', 'contabilidad/facturas/', 61] });
    expect((await t.run('buscar_en_registro', { texto: 'nada de esto' })).content).toContain('Nada en el registro con «nada de esto»');
  });

  it('says when a search found more than it shows', async () => {
    const many = Array.from({ length: 80 }, () => 'GCP').join('\n');
    const t = recordTools(fakeReader({ 'a.txt': many }).reader, { orgId: ORG, deep: false });
    const found = await t.run('buscar_en_registro', { texto: 'gcp' });
    expect(found.content.split('\n')).toHaveLength(1 + 60 + 1);
    expect(found.content).toContain('Y hay más: afina el texto o la carpeta.');
  });

  it('refuses paths that climb out of the record and searches too short, without asking the copy', async () => {
    const { reader, calls } = fakeReader(RECORD);
    const t = recordTools(reader, { orgId: ORG, deep: false });
    expect(await t.run('leer_registro', { ruta: '../otra/secreto.md' })).toMatchObject({ isError: true, content: expect.stringContaining('sin `..`') });
    expect(await t.run('listar_registro', { carpeta: 'a/../../b' })).toMatchObject({ isError: true });
    expect(await t.run('buscar_en_registro', { texto: 'g' })).toMatchObject({ isError: true });
    expect(await t.run('leer_registro', {})).toMatchObject({ isError: true, content: expect.stringContaining('Falta `ruta`') });
    expect(await t.run('leer_registro', { ruta: 'a.md', desde: 0 })).toMatchObject({ isError: true });
    expect(await t.run('leer_registro', { ruta: 'a.md', desde: 5, hasta: 2 })).toMatchObject({ isError: true });
    expect(calls).toEqual([]);
  });

  it('says plainly when the copy cannot be read, without its error', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = recordTools(fakeReader(RECORD, { fail: true }).reader, { orgId: ORG, deep: false });
    const out = await t.run('listar_registro', {});
    expect(out).toEqual({ content: 'No he podido leer el registro ahora. Dilo tal cual y no supongas lo que dice.', isError: true });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
