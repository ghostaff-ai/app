import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { missedNote, saveAttachments } from '../src/attachments';

const agent = () => ({ home: mkdtempSync(join(tmpdir(), 'adjuntos-')), uid: process.getuid!(), gid: process.getgid!() });

describe('the conversation’s files in ~/adjuntos/', () => {
  it('leaves each one there under its name, with its bytes', async () => {
    const a = agent();
    const missed = await saveAttachments([{ path: 'o/t/m/FACTURA-230.pdf', name: 'FACTURA-230.pdf' }], a, async (path) => Buffer.from(`bytes of ${path}`));
    expect(missed).toEqual([]);
    expect(readFileSync(join(a.home, 'adjuntos', 'FACTURA-230.pdf'), 'utf8')).toBe('bytes of o/t/m/FACTURA-230.pdf');
  });

  it('says which didn’t come, and keeps the rest', async () => {
    const a = agent();
    const missed = await saveAttachments([{ path: 'x', name: 'una.pdf' }, { path: 'y', name: 'otra.pdf' }], a, async (path) => (path === 'x' ? null : Buffer.from('y')));
    expect(missed).toEqual(['una.pdf']);
    expect(existsSync(join(a.home, 'adjuntos', 'otra.pdf'))).toBe(true);
    expect(missedNote(missed)).toContain('una.pdf');
    expect(missedNote([])).toBe('');
  });

  it('never writes outside its folder', async () => {
    const a = agent();
    expect(await saveAttachments([{ path: 'x', name: '../fuera.pdf' }, { path: 'x', name: '.bashrc' }], a, async () => Buffer.from('x'))).toEqual(['../fuera.pdf', '.bashrc']);
    expect(existsSync(join(a.home, 'fuera.pdf'))).toBe(false);
  });
});
