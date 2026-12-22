-- Round 14 of the character creator (Álvaro's look at rounds 11-13, 2026-12-22), fitted in design/blender/assemble.py
-- (design/README.md «Round 14»); the files are in supabase/storage/ghost-parts/.
--
-- Seventeen parts point at new files: the lightbulb upright, the coffee mug's handle out to the side, the headset
-- forward with its microphone round the face, the six hairstyles turned so the face they leave open is centred on the
-- eyes; the pocket nearer the middle, the apron lower and one sheet of cloth, the medal lower and its strap and the
-- glasses' cord unbroken, the travel pillow centred and smooth, the stethoscope made again, the lab coat's sleeves
-- hung from the arms and the backpack's straps closing under the arms. Their previous files stay in beta's and
-- production's buckets (upload never deletes), so a build that read the old rows still loads them.
--
-- The waistcoat and the suspenders are taken out (Álvaro didn't like them). A look saved with one of them loses its
-- body part, keeping its head part. Only the team uses the app, so a build still offering them is accepted: saving
-- one is refused as an unknown part.

update public.ghost_parts g set model = v.model, model_bytes = v.model_bytes
from (values
  ('lightbulb', 'lightbulb-3994b9c24fda.glb', 149192),
  ('coffee-mug', 'coffee-mug-6014dd758976.glb', 161880),
  ('headset', 'headset-43a5de858cb4.glb', 200816),
  ('hair-bob', 'hair-bob-bda8d7fc7b72.glb', 247348),
  ('hair-curls', 'hair-curls-f3463ed742ed.glb', 347044),
  ('hair-quiff', 'hair-quiff-0f9ab118c44b.glb', 244936),
  ('hair-spiky', 'hair-spiky-45fe4584f2e0.glb', 315620),
  ('hair-pigtails', 'hair-pigtails-b6ae4d7e526a.glb', 278852),
  ('hair-ponytail', 'hair-ponytail-e4e0db1044a1.glb', 244108),
  ('pocket', 'pocket-20da29d96e18.glb', 245036),
  ('apron', 'apron-026258bd93af.glb', 251892),
  ('medal', 'medal-18e159a4349c.glb', 251076),
  ('glasses-chain', 'glasses-chain-4995da72df0d.glb', 253956),
  ('travel-pillow', 'travel-pillow-ced1f92a4d0e.glb', 211488),
  ('stethoscope', 'stethoscope-d2e577a64410.glb', 270820),
  ('lab-coat', 'lab-coat-b7763813dae3.glb', 596632),
  ('backpack', 'backpack-02f272e21785.glb', 252188)
) as v(part, model, model_bytes)
where g.part = v.part;

update public.agents
set appearance = appearance #- '{parts,body}'
where appearance #>> '{parts,body}' in ('waistcoat', 'suspenders');

delete from public.ghost_parts where part in ('waistcoat', 'suspenders');
