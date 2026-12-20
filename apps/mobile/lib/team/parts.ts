// The dressed ghost's bundled models (ghost-creator.md): the base ghost, so a fresh install shows a ghost at once, and
// the letters an agent's name is written in. Each worn part is downloaded instead, when first worn (partModel.ts):
// the list of parts is public.ghost_parts, so the app doesn't grow with each part and a new one needs no build.

export const DRESSED_BASE_MODEL: number = require('../../assets/ghosts/parts/base.glb');

/** The letters an agent's name is written in on its badge and pocket: one flat mesh per character (letters.py). */
export const NAME_LETTERS_MODEL: number = require('../../assets/ghosts/parts/letters.glb');
