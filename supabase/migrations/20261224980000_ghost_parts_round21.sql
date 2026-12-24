-- Round 21 of the character creator (Álvaro, 2026-12-24), fitted in design/blender/assemble.py
-- (design/README.md «Round 21»); the files are in supabase/storage/ghost-parts/.
--
-- Seven body parts: the jacket and the lab coat smoothed and in one colour, the camera's strap going into
-- it through eyelets, the sash's rosette with a round middle, the glasses chain 8 mm nearer the body, the
-- stethoscope turned to the middle of the chest and the travel pillow smoothed again. Every other part
-- keeps its file. The previous files stay in beta's and production's buckets (upload never deletes).

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('camera', 'camera-9c9e3eb0a3c5.glb', 271084),
  ('glasses-chain', 'glasses-chain-99c224f51a13.glb', 252140),
  ('jacket', 'jacket-57d69edd51c5.glb', 576608),
  ('lab-coat', 'lab-coat-8ebad593344c.glb', 551568),
  ('sash', 'sash-44491e7bfe0d.glb', 264824),
  ('stethoscope', 'stethoscope-f2cc40763af8.glb', 271844),
  ('travel-pillow', 'travel-pillow-5ea8a4bf8e69.glb', 212364)
) as v(part, model, model_bytes)
where g.part = v.part;
