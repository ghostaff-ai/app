-- The head's second batch (Álvaro, 2026-12-21: more for the head, so head and body are balanced, and «some hair on
-- the ghost»): nine things for the head and five hairstyles, fitted in design/blender/assemble.py (AGENTS['creator']).
-- Their files are in supabase/storage/ghost-parts/. Additive: builds already installed list them as they read the rows.

insert into public.ghost_parts (part, slot, name, position, model, model_bytes) values
  ('crown', 'head', 'Corona', 105, 'crown-e5e4aa9c2dd8.glb', 216552),
  ('hard-hat', 'head', 'Casco de obra', 110, 'hard-hat-0b0ab2aa3b8a.glb', 177152),
  ('top-hat', 'head', 'Chistera', 115, 'top-hat-17fe1c52aeb6.glb', 189288),
  ('propeller-cap', 'head', 'Gorra con hélice', 120, 'propeller-cap-20c3b98d763a.glb', 208456),
  ('mortarboard', 'head', 'Birrete', 125, 'mortarboard-9d582b91772f.glb', 201636),
  ('visor', 'head', 'Visera de contable', 130, 'visor-d5d327f392fc.glb', 221224),
  ('lightbulb', 'head', 'Bombilla', 135, 'lightbulb-28c1d277d237.glb', 149512),
  ('sprout', 'head', 'Brote', 140, 'sprout-23d081d1b6f8.glb', 175708),
  ('headset', 'head', 'Diadema con micro', 145, 'headset-d5e68280c59b.glb', 202604),
  ('hair-bob', 'head', 'Melena', 150, 'hair-bob-71491d4c9813.glb', 246916),
  ('hair-curls', 'head', 'Rizos', 155, 'hair-curls-988ebdff98d1.glb', 347252),
  ('hair-quiff', 'head', 'Tupé', 160, 'hair-quiff-cb20c7230f1d.glb', 244888),
  ('hair-spiky', 'head', 'Pelo de punta', 165, 'hair-spiky-926bfc7b16fe.glb', 315796),
  ('hair-pigtails', 'head', 'Coletas', 170, 'hair-pigtails-2fe1d2955da7.glb', 243552);
