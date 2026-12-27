import { expect, it } from 'vitest';
import { WORDS_DAYS, wordsExpireAgents } from '../src/wordsExpire';

const ID = '7cefe08a-87fb-4484-9dde-fa6e2a45b2d8';

it('names no agent unless WORDS_EXPIRE_AGENTS does', () => {
  expect(wordsExpireAgents(undefined)).toEqual([]);
  expect(wordsExpireAgents('')).toEqual([]);
  expect(wordsExpireAgents(` ${ID} `)).toEqual([ID]);
});

it('fails on a name that is no id, instead of keeping its words in silence', () => {
  expect(() => wordsExpireAgents(`${ID} comunidad`)).toThrow(/comunidad/);
});

// What Órdago's privacy page tells its players: change that page before this.
it('keeps them 90 days', () => {
  expect(WORDS_DAYS).toBe(90);
});
