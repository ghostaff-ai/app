-- The head's second batch looked at (Álvaro, 2026-12-22): the crown, top hat, mortarboard, visor, lightbulb and five
-- hairstyles fitted again, so each row points at its new file; the high ponytail, left out on 2026-12-21, now fits;
-- and three things for the body (a sash, an apron, suspenders). Fitted in design/blender/assemble.py
-- (AGENTS['creator'], design/README.md «Round 12»); the files are in supabase/storage/ghost-parts/. Additive: the
-- previous files stay in beta's and production's buckets (upload never deletes), so a build that read the old rows still
-- loads them.

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('crown', 'crown-d03d4f378aa7.glb', 216132),
  ('top-hat', 'top-hat-e91fefd8d2bf.glb', 189428),
  ('mortarboard', 'mortarboard-9622bccd3f60.glb', 201892),
  ('visor', 'visor-858d76499cd8.glb', 222308),
  ('lightbulb', 'lightbulb-9eea08ce7da7.glb', 149400),
  ('hair-bob', 'hair-bob-be1430adc870.glb', 247096),
  ('hair-curls', 'hair-curls-1603a4546f43.glb', 347496),
  ('hair-quiff', 'hair-quiff-6fe98fadae8e.glb', 245320),
  ('hair-spiky', 'hair-spiky-520ad5021cb9.glb', 315252),
  ('hair-pigtails', 'hair-pigtails-3c5769137e85.glb', 238488)
) as v(part, model, model_bytes)
where g.part = v.part;

insert into public.ghost_parts (part, slot, name, position, model, model_bytes) values
  ('hair-ponytail', 'head', 'Coleta alta', 175, 'hair-ponytail-2570e46e0430.glb', 244272),
  ('sash', 'body', 'Banda con escarapela', 180, 'sash-6af48ef09934.glb', 263036),
  ('apron', 'body', 'Delantal', 185, 'apron-dd150c40aa9b.glb', 259964),
  ('suspenders', 'body', 'Tirantes', 190, 'suspenders-914b9b2febd6.glb', 301292);
