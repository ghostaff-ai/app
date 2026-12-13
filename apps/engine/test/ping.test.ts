import { describe, expect, it } from 'vitest';
import { avisosFromRows, avisosLine, withoutPing } from '../src/ping';

describe('withoutPing', () => {
  it('takes the level out of a run’s words, wherever it is and however it is written', () => {
    expect(withoutPing('La 0.50.0 sigue parada.\n<nivel>informa</nivel>')).toBe('La 0.50.0 sigue parada.');
    expect(withoutPing('`<nivel>te necesita</nivel>`\n¿La rehaces tú?')).toBe('¿La rehaces tú?');
    expect(withoutPing('Hecho <NIVEL>contesta')).toBe('Hecho');
  });

  it('leaves words without one as they are', () => {
    expect(withoutPing('Encontré 12 organizadores.')).toBe('Encontré 12 organizadores.');
  });

  it('takes an aviso out too', () => {
    expect(withoutPing('La 0.50.0 está en producción.\n<aviso>release-publicada</aviso>\n<nivel>informa</nivel>')).toBe('La 0.50.0 está en producción.');
  });
});

describe('avisosLine', () => {
  it('names each aviso with how to fire it, and says nothing for an agent without any', () => {
    const line = avisosLine([
      { key: 'release-publicada', label: 'Release publicada' },
      { key: 'release-bloqueada', label: 'Release bloqueada' },
    ]);
    expect(line).toContain('`<aviso>release-publicada</aviso>` («Release publicada»), `<aviso>release-bloqueada</aviso>` («Release bloqueada»)');
    expect(avisosLine([])).toBe('');
    expect(avisosLine(undefined)).toBe('');
  });

  it('orders an agent\'s avisos oldest first, from the row the database embeds', () => {
    expect(
      avisosFromRows([
        { key: 'b', label: 'B', created_at: '2026-12-14T10:00:00Z' },
        { key: 'a', label: 'A', created_at: '2026-12-13T10:00:00Z' },
      ]),
    ).toEqual([{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
    expect(avisosFromRows(null)).toEqual([]);
  });
});
