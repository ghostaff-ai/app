import { describe, expect, it } from 'vitest';
import { withoutPing } from '../src/ping';

describe('withoutPing', () => {
  it('takes the level out of a run’s words, wherever it is and however it is written', () => {
    expect(withoutPing('La 0.50.0 sigue parada.\n<nivel>informa</nivel>')).toBe('La 0.50.0 sigue parada.');
    expect(withoutPing('`<nivel>te necesita</nivel>`\n¿La rehaces tú?')).toBe('¿La rehaces tú?');
    expect(withoutPing('Hecho <NIVEL>contesta')).toBe('Hecho');
  });

  it('leaves words without one as they are', () => {
    expect(withoutPing('Encontré 12 organizadores.')).toBe('Encontré 12 organizadores.');
  });
});
