-- Round 16 of the character creator (Álvaro, 2026-12-22), fitted in design/blender/assemble.py
-- (design/README.md «Round 16»); the files are in supabase/storage/ghost-parts/.
--
-- The crown sits down on the head, open underneath; the medal hangs from one unbroken ribbon threaded through its
-- ring; the glasses' cord is tied at the frame's corners; the apron is a new model, a front panel lying on the body
-- with a continuous neck strap; the backpack has no straps and lies flush on the back. Every strap is now one piece
-- with no sharp turn, which re-cut the camera's and the badge's. Their previous files stay in beta's and production's
-- buckets (upload never deletes), so a build that read the old rows still loads them.

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('crown', 'crown-5c5f431017eb.glb', 218212),
  ('medal', 'medal-05de2dd91176.glb', 249168),
  ('glasses-chain', 'glasses-chain-0c31c61287dd.glb', 252960),
  ('apron', 'apron-6050511a2b8d.glb', 266828),
  ('backpack', 'backpack-877311e801b6.glb', 256480),
  ('camera', 'camera-ef5ce97872d7.glb', 271592),
  ('badge', 'badge-6260c924306c.glb', 129088)
) as v(part, model, model_bytes)
where g.part = v.part;
