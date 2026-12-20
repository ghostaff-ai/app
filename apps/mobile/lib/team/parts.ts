import type { AppearancePart } from '@ghostaff/shared';

// The dressed ghost's models (ghost-creator.md): the base ghost and every part it can wear, each made on the base in
// its space, so they sit right loaded at the origin together (made light in the design pipeline, light_agent.py on
// spike/ghost-retopo). Bundled; a new part in APPEARANCE_PARTS needs its model here, or this file doesn't typecheck.

export const DRESSED_BASE_MODEL: number = require('../../assets/ghosts/parts/base.glb');

export const PART_MODELS: Record<AppearancePart, number> = {
  bun: require('../../assets/ghosts/parts/bun.glb'),
  beret: require('../../assets/ghosts/parts/beret.glb'),
  headphones: require('../../assets/ghosts/parts/headphones.glb'),
  'collar-tie': require('../../assets/ghosts/parts/collar-tie.glb'),
  scarf: require('../../assets/ghosts/parts/scarf.glb'),
  badge: require('../../assets/ghosts/parts/badge.glb'),
  pocket: require('../../assets/ghosts/parts/pocket.glb'),
  jacket: require('../../assets/ghosts/parts/jacket.glb'),
};

/** The letters an agent's name is written in on its badge and pocket: one flat mesh per character (letters.py). */
export const NAME_LETTERS_MODEL: number = require('../../assets/ghosts/parts/letters.glb');
