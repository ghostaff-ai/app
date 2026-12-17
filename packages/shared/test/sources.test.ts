import { describe, expect, it } from 'vitest';
import { messageSources, sourcesLines } from '../src/chat';

describe("an answer's sources (agent-memory.md decision 17)", () => {
  it('reads the files and what is missing, tolerating a newer or broken shape', () => {
    expect(messageSources([{ type: 'text', text: 'x' }, { type: 'sources', paths: ['a.md', 3, ''], missing: '  El IVA ' }])).toEqual({ paths: ['a.md'], missing: 'El IVA' });
    expect(messageSources([{ type: 'sources', paths: [] }])).toBeNull();
    expect(messageSources([{ type: 'sources', paths: 'a.md' }])).toBeNull();
    expect(messageSources([{ type: 'text', text: 'x' }])).toBeNull();
  });

  it('reads to an agent later as lines', () => {
    expect(sourcesLines([{ type: 'sources', paths: ['a.md', 'b/c.md'], missing: 'El IVA' }])).toEqual(['(Fuentes: a.md, b/c.md)', '(No está en el registro: El IVA)']);
    expect(sourcesLines([{ type: 'sources', paths: [], missing: 'El IVA' }])).toEqual(['(No está en el registro: El IVA)']);
    expect(sourcesLines([])).toEqual([]);
  });
});
