-- Round 19 of the character creator (Álvaro, 2026-12-23), fitted in design/blender/assemble.py
-- (design/README.md «Round 19»); the files are in supabase/storage/ghost-parts/.
--
-- Seven body parts mended: the sash's rosette keeps its round shape, the lab coat is made again with its sleeves
-- along the ghost's arms, the medal hangs from one continuous band, the pearls hang heavier at the front, the
-- glasses' cord ties onto the frame, the stethoscope lies on the chest with even tubes and the travel pillow is
-- smooth on its sides. Every other part keeps its file. The previous files stay in beta's and production's buckets
-- (upload never deletes).

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('glasses-chain', 'glasses-chain-dc9a9b2f08ea.glb', 252128),
  ('lab-coat', 'lab-coat-e36030f5b154.glb', 607620),
  ('medal', 'medal-f93a2080301e.glb', 246044),
  ('pearls', 'pearls-628c8ed8af6a.glb', 280540),
  ('sash', 'sash-031b00afe632.glb', 262580),
  ('stethoscope', 'stethoscope-8f221ac8df23.glb', 272124),
  ('travel-pillow', 'travel-pillow-8ccce39f88b1.glb', 211948)
) as v(part, model, model_bytes)
where g.part = v.part;
