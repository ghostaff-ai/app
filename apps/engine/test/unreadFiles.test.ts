import { describe, expect, it } from 'vitest';
import { UNREAD_LINES, unreadLines, viewNote } from '../src/unreadFiles';

describe('unreadLines', () => {
  it('is nothing when every file was read whole, or when it is not known', () => {
    expect(unreadLines('comercial', null)).toBeNull();
    expect(unreadLines('comercial', { widgets: null, photo: null, trays: [], collections: [], decisions: [] })).toBeNull();
    expect(unreadLines('comercial', { widgets: null, photo: { skipped: [], error: null }, trays: [{ name: 'radar', skipped: [], error: null }], collections: [], decisions: [] })).toBeNull();
  });

  it('names the skipped proposal by its reason alone, and a block or item by its place from 1', () => {
    const out = unreadLines('comercial', {
      widgets: null, photo: { skipped: [{ index: -1, reason: 'la propuesta: motivo pasa de 200 caracteres' }, { index: 0, reason: 'falta titulo' }], error: null },
      trays: [{ name: 'radar', skipped: [{ index: 4, reason: '«a»: id repetido' }], error: null }],
      collections: [],
      decisions: [],
    })!;
    expect(out.split('\n').slice(1)).toEqual([
      '- `agentes/comercial/foto.yaml`: la propuesta: motivo pasa de 200 caracteres',
      '- `agentes/comercial/foto.yaml`: el bloque 1: falta titulo',
      '- `agentes/comercial/bandejas/radar.yaml`: el elemento 5: «a»: id repetido',
    ]);
  });

  it('names a decision nobody sees before anything else', () => {
    const out = unreadLines('seo', {
      widgets: null, photo: { skipped: [{ index: 0, reason: 'falta titulo' }], error: null },
      trays: [],
      collections: [],
      decisions: [{ recordId: 'seo-glosario', reason: 'no se puede leer, así que nadie la ve: línea 2' }],
    })!;
    expect(out.split('\n')[1]).toBe('- `por-decidir/seo-glosario.yaml`: no se puede leer, así que nadie la ve: línea 2');
  });

  it('names only the error of a file it cannot read: the skipped items it keeps are of its last good version', () => {
    const out = unreadLines('comercial', {
      widgets: null, photo: null,
      trays: [{ name: 'radar', skipped: [{ index: 3, reason: 'falta titulo' }], error: 'no es YAML válido' }],
      collections: [],
      decisions: [],
    })!;
    expect(out.split('\n').slice(1)).toEqual([
      '- `agentes/comercial/bandejas/radar.yaml` no se puede leer: no es YAML válido. Se sigue viendo lo último que se pudo leer de él, si lo hubo.',
    ]);
  });

  it('keeps the prompt bounded: at most UNREAD_LINES problems, then how many more, each reason on one short line', () => {
    const skipped = Array.from({ length: UNREAD_LINES + 5 }, (_, i) => ({ index: i, reason: `${'x'.repeat(400)}\nmás` }));
    const out = unreadLines('organico', { widgets: null, photo: null, trays: [], collections: [{ name: 'piezas', skipped, error: null }], decisions: [] })!;
    const lines = out.split('\n');
    expect(lines).toHaveLength(1 + UNREAD_LINES + 1);
    expect(lines.at(-1)).toBe('- y 5 más.');
    expect(lines[1]!.length).toBeLessThan(400);
    expect(lines[1]!.endsWith('…')).toBe(true);
  });
});

describe('viewNote', () => {
  it('is empty for a clean file, names what is skipped, or says the file cannot be read', () => {
    expect(viewNote(() => ({ skipped: [] }), 'el bloque')).toBe('');
    expect(viewNote(() => ({ skipped: [{ index: 1, reason: 'falta titulo' }] }), 'el elemento')).toBe(
      '\n\nGhostaff no enseña esto de este fichero (el número es su lugar en la lista, desde 1):\n- el elemento 2: falta titulo',
    );
    expect(
      viewNote(() => {
        throw new Error('no es YAML válido');
      }, 'el bloque'),
    ).toBe('\n\nGhostaff no puede leer este fichero: no es YAML válido. Se sigue viendo lo último que se pudo leer de él, si lo hubo.');
  });
});
