import { describe, expect, it } from 'vitest';
import { looksRandom, withoutAppPasswords } from '../src/mail';

describe('withoutAppPasswords', () => {
  it("takes out Google's four groups of four, with the letters together", () => {
    const r = withoutAppPasswords('mi contraseña es qwrt zxcv bnmk plkj gracias', '[quitada]');
    expect(r.found).toEqual(['qwrtzxcvbnmkplkj']);
    expect(r.text).toBe('mi contraseña es [quitada] gracias');
  });

  it("takes out Apple's hyphenated groups and sixteen letters together", () => {
    expect(withoutAppPasswords('abcd-fghj-klmn-pqrs').found).toEqual(['abcdfghjklmnpqrs']);
    expect(withoutAppPasswords('ahí va: xkcdqwrtplmnbvcz').found).toEqual(['xkcdqwrtplmnbvcz']);
    expect(withoutAppPasswords('ahí va: xkcdqwrtplmnbvcz').text).toBe('ahí va: ');
  });

  it('takes the password, not the four-letter words next to it', () => {
    expect(withoutAppPasswords('toma qwrt zxcv bnmk plkj')).toEqual({ text: 'toma', found: ['qwrtzxcvbnmkplkj'] });
    expect(withoutAppPasswords('qwrt zxcv bnmk plkj para todo', '·')).toEqual({ text: '· para todo', found: ['qwrtzxcvbnmkplkj'] });
  });

  it('takes out every one in a message', () => {
    expect(withoutAppPasswords('qwrt zxcv bnmk plkj y luego xkcdqwrtplmnbvcz').found).toHaveLength(2);
  });

  it('leaves sentences and long words alone', () => {
    for (const s of [
      'para esta casa hace falta luz',
      'pero como sale bien todo',
      'son transformaciones constitucionales',
      'cada vez está todo mejor',
      'Qwrt zxcv bnmk plkj', // a capital: not an app password
      'qwrt zxcv bnmk', // three groups
      'qwrt zxcv-bnmk plkj', // mixed separators
      'código abcdfghjklmnpqrst', // twenty letters
    ]) {
      expect(withoutAppPasswords(s)).toEqual({ text: s, found: [] });
    }
  });

  it('tells random letters from words', () => {
    expect(looksRandom('qwrtzxcvbnmkplkj')).toBe(true);
    expect(looksRandom('transformaciones')).toBe(false);
    expect(looksRandom('paraestacasahace')).toBe(false);
  });
});
