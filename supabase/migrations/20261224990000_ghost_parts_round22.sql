-- Round 22 of the character creator (Álvaro, 2026-12-24), fitted in design/blender/assemble.py
-- (design/README.md «Round 22»); the files are in supabase/storage/ghost-parts/.
--
-- Three body parts: the sash's rosette with its lower petals made again as the top ones mirrored, and
-- the jacket and the travel pillow smoothed further. Every other part keeps its file. The previous
-- files stay in beta's and production's buckets (upload never deletes).

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('jacket', 'jacket-139f07a8094e.glb', 569888),
  ('sash', 'sash-07b8c48c89ed.glb', 275200),
  ('travel-pillow', 'travel-pillow-e8bd72df7ae6.glb', 212352)
) as v(part, model, model_bytes)
where g.part = v.part;
