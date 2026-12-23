-- Round 18 of the character creator (Álvaro, 2026-12-23), fitted in design/blender/assemble.py
-- (design/README.md «Round 18»); the files are in supabase/storage/ghost-parts/.
--
-- Eight head parts cleaned up: the bun in the hair's colour, the crown's jewels, the noise above the top hat's ribbon
-- and under the mortarboard's board, the visor's stripe, the sprout and the coffee mug where Álvaro placed them, and
-- the headset at full size with its microphone lower. Every other part keeps its file. The previous files stay in
-- beta's and production's buckets (upload never deletes).

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('bun', 'bun-4d08488f34ec.glb', 187344),
  ('coffee-mug', 'coffee-mug-e35214050854.glb', 162236),
  ('crown', 'crown-39595f6867f0.glb', 218592),
  ('headset', 'headset-e0fd6ce43d85.glb', 201292),
  ('mortarboard', 'mortarboard-e6a60b7283ed.glb', 201612),
  ('sprout', 'sprout-d871e2d71013.glb', 176112),
  ('top-hat', 'top-hat-5d03563000b8.glb', 189336),
  ('visor', 'visor-f14016329b8c.glb', 220296)
) as v(part, model, model_bytes)
where g.part = v.part;
