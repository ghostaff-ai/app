-- Round 17 of the character creator (Álvaro, 2026-12-22), fitted in design/blender/assemble.py
-- (design/README.md «Round 17»); the files are in supabase/storage/ghost-parts/.
--
-- The base ghost's head is made upright (it leaned 4.5 degrees to the viewer's right) and every part is fitted on it
-- again, so all of them get new files. The bundled base (apps/mobile/assets/ghosts/parts/base.glb) is the
-- straightened one, and an older build keeps its own base, whose parts these no longer match: the app is internal
-- only, and its installed builds need no compatibility (2026-12-21). The previous files stay in beta's and
-- production's buckets (upload never deletes).

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('apron', 'apron-0b28ce85045e.glb', 266940),
  ('backpack', 'backpack-f733cce8d88b.glb', 256912),
  ('badge', 'badge-a2a1658b30c2.glb', 129088),
  ('beret', 'beret-4db9121d4b32.glb', 166240),
  ('bow-tie', 'bow-tie-aaa8752c00d7.glb', 128740),
  ('bun', 'bun-2fac03ddcd41.glb', 199104),
  ('camera', 'camera-d11af5564d79.glb', 271620),
  ('cape', 'cape-5fd7ca334cc8.glb', 392276),
  ('coffee-mug', 'coffee-mug-0f697d22b238.glb', 162236),
  ('collar-tie', 'collar-tie-617f4f4a9386.glb', 225504),
  ('crown', 'crown-25dbc671798b.glb', 218364),
  ('glasses-chain', 'glasses-chain-4bbe0d45fa5f.glb', 252956),
  ('hair-bob', 'hair-bob-0a6b5c7150f7.glb', 247356),
  ('hair-curls', 'hair-curls-ff3b141b2843.glb', 346564),
  ('hair-pigtails', 'hair-pigtails-e8844b091741.glb', 278332),
  ('hair-ponytail', 'hair-ponytail-449825f931da.glb', 244096),
  ('hair-quiff', 'hair-quiff-a13a0b51e488.glb', 244780),
  ('hair-spiky', 'hair-spiky-316b1cc64e26.glb', 315432),
  ('hard-hat', 'hard-hat-a239918e8b75.glb', 177072),
  ('headphones', 'headphones-522212e18668.glb', 254272),
  ('headset', 'headset-7b5bf7324ba2.glb', 201516),
  ('jacket', 'jacket-b03250a63ca0.glb', 664736),
  ('lab-coat', 'lab-coat-7192b2448053.glb', 593988),
  ('lightbulb', 'lightbulb-887127af5514.glb', 149128),
  ('medal', 'medal-d13cfaf628cc.glb', 249176),
  ('mortarboard', 'mortarboard-f11f793e0ea7.glb', 201940),
  ('party-hat', 'party-hat-2f7d14843c78.glb', 141036),
  ('pearls', 'pearls-82a16c2de713.glb', 281620),
  ('pocket', 'pocket-ee56f5ddae0a.glb', 241844),
  ('propeller-cap', 'propeller-cap-54e11a32fc68.glb', 208360),
  ('sash', 'sash-55a429c5a0d0.glb', 262636),
  ('scarf', 'scarf-c459c123ea51.glb', 423360),
  ('sprout', 'sprout-3787f54f54b1.glb', 176056),
  ('stethoscope', 'stethoscope-0922fa176355.glb', 270800),
  ('top-hat', 'top-hat-fe3cc7e34cac.glb', 189464),
  ('travel-pillow', 'travel-pillow-df99ce724afb.glb', 212364),
  ('visor', 'visor-93aece1f6967.glb', 222048)
) as v(part, model, model_bytes)
where g.part = v.part;
