import { describe, expect, it } from 'vitest';
import { KEY_ITEMS_MAX, KEY_KNOWLEDGE_PATH, type KeyKnowledge, parseKeyKnowledge, writeKeyKnowledge } from '../src/record';

const list: KeyKnowledge = {
  reviewedOn: '2026-12-17',
  lastChange: 'Añadí «Cómo facturáis» al ver facturas en el correo.',
  items: [
    { title: 'Cómo facturáis', reason: 'Sin saberlo, Finanzas no puede cuadrar el mes.', known: false, files: [] },
    { title: 'Quiénes son los clientes', reason: 'Casi todo lo que se escribe va a ellos.', known: true, files: ['memoria/empresa/clientes.md', 'ventas/clientes.csv'] },
  ],
};

describe('the key things the main agent keeps (agent-memory.md decision 18)', () => {
  it('lives in the organisation memory', () => {
    expect(KEY_KNOWLEDGE_PATH).toBe('memoria/empresa/lo-que-hay-que-saber.md');
  });

  it('reads back what it wrote', () => {
    const text = writeKeyKnowledge(list);
    expect(text).toContain('## Cómo facturáis\nPor qué: Sin saberlo, Finanzas no puede cuadrar el mes.\nEstado: falta');
    expect(text).toContain('Archivos: memoria/empresa/clientes.md, ventas/clientes.csv');
    expect(parseKeyKnowledge(text)).toEqual(list);
  });

  it('keeps one line per field, whatever it was given', () => {
    const text = writeKeyKnowledge({ ...list, lastChange: 'una\n## trampa', items: [{ title: 'Un\ntítulo', reason: 'por\nqué', known: false, files: [] }] });
    const back = parseKeyKnowledge(text);
    expect(back.items).toEqual([{ title: 'Un título', reason: 'por qué', known: false, files: [] }]);
    expect(back.lastChange).toBe('una ## trampa');
  });

  it('tolerates a hand edit: unknown lines skipped, items without a title or a state left out', () => {
    const back = parseKeyKnowledge(
      [
        '# Otra cabecera',
        'Revisado: ayer',
        'algo suelto',
        '## Sin estado',
        'Por qué: x',
        '##   ',
        'Estado: sabe',
        '## Bien',
        'estado: SABE',
        'Archivos: a.md, a.md, b.md',
        'Nota: ignorada',
        '## Falta, con archivos de más',
        'Estado: falta',
        'Archivos: c.md',
      ].join('\n'),
    );
    expect(back.reviewedOn).toBeNull();
    expect(back.items).toEqual([
      { title: 'Bien', reason: '', known: true, files: ['a.md', 'b.md'] },
      { title: 'Falta, con archivos de más', reason: '', known: false, files: [] },
    ]);
  });

  it('reads an empty or foreign file as an empty list, and never more than the most items', () => {
    expect(parseKeyKnowledge('')).toEqual({ reviewedOn: null, lastChange: null, items: [] });
    const many = Array.from({ length: KEY_ITEMS_MAX + 3 }, (_, i) => `## Cosa ${i}\nEstado: falta`).join('\n');
    expect(parseKeyKnowledge(many).items).toHaveLength(KEY_ITEMS_MAX);
  });
});
