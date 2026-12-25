import type { PictureBox } from '@ghostaff/shared';
import { ghostPictureUrl } from '@ghostaff/shared/services';
import stills from '../../assets/ghosts/parts/stills.json';
import { supabase } from '../supabase';

// The dressed ghost's bundled models (ghost-creator.md): the base ghost, so a fresh install shows a ghost at once, and
// the letters an agent's name is written in. Each worn part is downloaded instead, when first worn (partModel.ts):
// the list of parts is public.ghost_parts, so the app doesn't grow with each part and a new one needs no build.
// Wherever a ghost is small it is a picture (AgentFace): the bare base's is bundled too, with its smiling eyes, and
// each part's layer is downloaded from the same bucket (scripts/ghost-stills.mjs makes them all).

export const DRESSED_BASE_MODEL: number = require('../../assets/ghosts/parts/base.glb');

/** The letters an agent's name is written in on its badge and pocket: one flat mesh per character (letters.py). */
export const NAME_LETTERS_MODEL: number = require('../../assets/ghosts/parts/letters.glb');

/** The bare base's still picture, and the same with smiling eyes; they fill DRESSED_BASE_BOX. */
export const DRESSED_BASE_PICTURE: number = require('../../assets/ghosts/parts/base.png');
export const DRESSED_BASE_HAPPY: number = require('../../assets/ghosts/parts/base-happy.png');

/** The frame every part's picture box is in: the bare base's picture, from [0, 0]. */
export const DRESSED_BASE_BOX = stills.base as PictureBox;

/** Where a part's picture is read from: the public bucket, its name changing with its content, so any cache keeps it. */
export const partPictureUri = (file: string): string => ghostPictureUrl(supabase, file);
