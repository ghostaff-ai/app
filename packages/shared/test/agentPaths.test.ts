import { describe, expect, it } from 'vitest';
import { inRecordPaths, parseCompanyPaths, parseRecordPaths } from '../src/record/agents';

describe('parseRecordPaths', () => {
  it('reads no paths as the whole record', () => {
    expect(parseRecordPaths(null)).toBeNull();
    expect(parseRecordPaths(undefined)).toBeNull();
  });

  it('keeps folders, files and exclusions', () => {
    const paths = ['memoria/empresa/trabajo/', 'cv/', '!cv/recibidos/', 'memoria/empresa/jaime.md'];
    expect(parseRecordPaths(paths)).toEqual(paths);
  });

  it('rejects escaping paths', () => {
    for (const bad of ['../x', '/etc', '.git/', 'a/../b', '', '!', 'a//b', 'x/.git/hooks']) {
      expect(() => parseRecordPaths([bad]), bad).toThrow();
    }
  });

  it('rejects what is not a list of strings, and an empty list', () => {
    expect(() => parseRecordPaths('cv/')).toThrow();
    expect(() => parseRecordPaths([1])).toThrow();
    expect(() => parseRecordPaths([])).toThrow();
  });
});

describe('parseCompanyPaths', () => {
  it('reads paths under memoria/empresa/, none when absent', () => {
    expect(parseCompanyPaths(['trabajo/', 'respuestas.md'])).toEqual(['trabajo/', 'respuestas.md']);
    expect(parseCompanyPaths(undefined)).toEqual([]);
    expect(parseCompanyPaths(null)).toEqual([]);
  });

  it('rejects an exclusion or an escaping path', () => {
    for (const bad of ['!trabajo/', '../salud.md', '/trabajo/', '.git/', '']) {
      expect(() => parseCompanyPaths([bad]), bad).toThrow();
    }
  });
});

describe('a path that looks like an option', () => {
  it('is refused, as the runner refuses it', () => {
    expect(() => parseRecordPaths(['-x'])).toThrow();
    expect(() => parseRecordPaths(['!-x'])).toThrow();
    expect(() => parseCompanyPaths(['--help'])).toThrow();
  });
});

describe('inRecordPaths', () => {
  it('a folder by prefix, a file exactly, the last pattern that matches wins', () => {
    expect(inRecordPaths('memoria/empresa/trabajo/a.md', ['memoria/empresa/trabajo/'])).toBe(true);
    expect(inRecordPaths('memoria/empresa/salud.md', ['memoria/empresa/trabajo/', 'cv/'])).toBe(false);
    expect(inRecordPaths('cv/recibidos/x.pdf', ['cv/', '!cv/recibidos/'])).toBe(false);
    expect(inRecordPaths('memoria/empresa/respuestas.md', ['memoria/empresa/respuestas.md'])).toBe(true);
    expect(inRecordPaths('memoria/empresa/respuestas.md.bak', ['memoria/empresa/respuestas.md'])).toBe(false);
  });
});
