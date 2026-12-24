-- Round 20 of the character creator (Álvaro, 2026-12-24), fitted in design/blender/assemble.py
-- (design/README.md «Round 20»); the files are in supabase/storage/ghost-parts/.
--
-- Three head parts: the top hat's crown and the mortarboard's cap and board made again where Tripo had
-- joined them in a jagged seam, and the headset's microphone 3 cm lower. Every other part keeps its file.
-- The previous files stay in beta's and production's buckets (upload never deletes).

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('headset', 'headset-1b6dde86b314.glb', 201324),
  ('mortarboard', 'mortarboard-a47085e448de.glb', 316592),
  ('top-hat', 'top-hat-c91329e780ca.glb', 342188)
) as v(part, model, model_bytes)
where g.part = v.part;
