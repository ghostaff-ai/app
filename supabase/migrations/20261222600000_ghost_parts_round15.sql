-- Round 15 of the character creator (Álvaro, 2026-12-22), fitted in design/blender/assemble.py
-- (design/README.md «Round 15»); the files are in supabase/storage/ghost-parts/.
--
-- The headset's microphone is under half its size and its arm runs lower, clear of the eye; the coffee mug stands on the
-- middle of the head. Their previous files stay in beta's and production's buckets (upload never deletes), so a
-- build that read the old rows still loads them.

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('headset', 'headset-61934dc4f13d.glb', 200944),
  ('coffee-mug', 'coffee-mug-5a13d0b164de.glb', 162108)
) as v(part, model, model_bytes)
where g.part = v.part;
