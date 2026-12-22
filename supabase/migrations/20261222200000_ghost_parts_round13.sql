-- Round 13 of the character creator (Álvaro's picks, 2026-12-22): the pigtails made again from a new picture (a
-- textured cap and two tails), so its row points at its new file; and eight new parts: a coffee mug perched on the head,
-- and for the body a lab coat (with sleeves over the arms), a medal, a pearl necklace, glasses on a chain, a
-- stethoscope, a travel pillow and a backpack. Fitted in design/blender/assemble.py (AGENTS['creator'],
-- design/README.md «Round 13»); the files are in supabase/storage/ghost-parts/. Additive: the previous pigtails file
-- stays in beta's and production's buckets (upload never deletes), so a build that read the old row still loads it.

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('hair-pigtails', 'hair-pigtails-18bec7aa5c74.glb', 278780)
) as v(part, model, model_bytes)
where g.part = v.part;

insert into public.ghost_parts (part, slot, name, position, model, model_bytes) values
  ('coffee-mug', 'head', 'Taza de café', 195, 'coffee-mug-7954230f5ac2.glb', 161820),
  ('lab-coat', 'body', 'Bata de laboratorio', 200, 'lab-coat-11b6fa79cc2d.glb', 572304),
  ('medal', 'body', 'Medalla', 205, 'medal-46092865a356.glb', 255484),
  ('pearls', 'body', 'Collar de perlas', 210, 'pearls-9862443e66b9.glb', 281504),
  ('glasses-chain', 'body', 'Gafas colgadas', 215, 'glasses-chain-08420b772102.glb', 253924),
  ('stethoscope', 'body', 'Estetoscopio', 220, 'stethoscope-e55fcb5dbb81.glb', 254924),
  ('travel-pillow', 'body', 'Almohada de viaje', 225, 'travel-pillow-a55c58d3e72d.glb', 235744),
  ('backpack', 'body', 'Mochila', 230, 'backpack-c60138e8aada.glb', 254252);
