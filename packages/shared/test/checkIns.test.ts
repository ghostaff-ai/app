import { describe, expect, it } from 'vitest';
import { CHECK_IN_KEYS, CHECK_INS, checkInOf, invalidWhen, isCheckInKey } from '../src';

describe('Dirección’s questions', () => {
  it('has each key once, with a timetable that is one', () => {
    expect(CHECK_INS.map((c) => c.key)).toEqual([...CHECK_IN_KEYS]);
    for (const c of CHECK_INS) {
      expect(invalidWhen(c.when), c.key).toBeNull();
      expect(c.question).toMatch(/^¿.+\?$/);
      expect(c.answers.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('puts the generic ones first (decision 4)', () => {
    expect(CHECK_INS.slice(0, 3).map((c) => c.key)).toEqual(['dia', 'semana', 'preocupa']);
    expect(checkInOf('sueno').question).toBe('¿Cómo has dormido?');
    expect(isCheckInKey('dia')).toBe(true);
    expect(isCheckInKey('horoscopo')).toBe(false);
  });
});
