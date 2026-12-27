-- The small pictures of a dressed ghost (ghost-creator.md): wherever an agent is small (cards, chat, Equipo, the
-- deck) the app draws a picture, and a dressed agent's is layers stacked in one frame, the bare base's (bundled in
-- the app) and each part it wears, so no combination needs a picture of its own and a new part needs no new build.
-- Each part's layer is a file in the public bucket `ghost-parts` beside its model, named after its content
-- (<part>-<sha256's first 12>.png, scripts/ghost-stills.mjs), with its box in the base's frame: [x, y, width,
-- height] in pixels, where the bare base fills [0, 0, 221, 256]; a hat's box reaches above it, a cape's beside it.
-- A part that doesn't show from the front (the backpack) has no layer. A build from before this ignores both columns.

alter table public.ghost_parts
  add column picture text,
  add column picture_box integer[];

update public.ghost_parts g set picture = v.picture, picture_box = v.picture_box
from (values
  ('apron', 'apron-e2d1977d05ee.png', array[52, 87, 130, 135]),
  ('badge', 'badge-d08928a83c36.png', array[53, 95, 129, 66]),
  ('beret', 'beret-f2ebc2f794ce.png', array[61, -36, 128, 86]),
  ('bow-tie', 'bow-tie-32e151b77d01.png', array[73, 109, 51, 32]),
  ('bun', 'bun-73c4e77daf91.png', array[104, -35, 47, 40]),
  ('camera', 'camera-6bbc4bcce94d.png', array[53, 96, 129, 60]),
  ('cape', 'cape-f2c2676a7f71.png', array[4, 92, 220, 149]),
  ('coffee-mug', 'coffee-mug-8d5f6859b67d.png', array[99, -39, 53, 42]),
  ('collar-tie', 'collar-tie-fbe0474f98ab.png', array[45, 101, 144, 108]),
  ('crown', 'crown-131624470920.png', array[61, -50, 117, 79]),
  ('glasses-chain', 'glasses-chain-601254ce71e6.png', array[43, 104, 139, 59]),
  ('hair-bob', 'hair-bob-3037d8057676.png', array[34, -26, 170, 109]),
  ('hair-curls', 'hair-curls-7358784cf74a.png', array[32, -33, 179, 112]),
  ('hair-pigtails', 'hair-pigtails-595eb9da0742.png', array[44, -17, 166, 114]),
  ('hair-ponytail', 'hair-ponytail-4f7ce2775b6d.png', array[60, -10, 155, 102]),
  ('hair-quiff', 'hair-quiff-c68127a471f9.png', array[53, -46, 139, 129]),
  ('hair-spiky', 'hair-spiky-6cf8c39e81bc.png', array[47, -47, 145, 129]),
  ('hard-hat', 'hard-hat-da602712ff2d.png', array[61, -43, 119, 81]),
  ('headphones', 'headphones-02f25c67cff4.png', array[34, -17, 171, 104]),
  ('headset', 'headset-1a9d86789bcc.png', array[35, -12, 171, 112]),
  ('jacket', 'jacket-f84f41fdfb18.png', array[-11, 100, 244, 142]),
  ('lab-coat', 'lab-coat-d742ead52a28.png', array[-20, 95, 261, 136]),
  ('lightbulb', 'lightbulb-b10d3cc6556a.png', array[102, -63, 39, 57]),
  ('medal', 'medal-f320481b13d8.png', array[53, 94, 129, 99]),
  ('mortarboard', 'mortarboard-17dcd5a1c422.png', array[40, -50, 154, 88]),
  ('party-hat', 'party-hat-5465b8164ca6.png', array[105, -61, 48, 67]),
  ('pearls', 'pearls-561e307c9e10.png', array[29, 88, 175, 77]),
  ('pocket', 'pocket-1efbd0f688e5.png', array[112, 135, 36, 56]),
  ('propeller-cap', 'propeller-cap-25002c5b19ae.png', array[57, -63, 124, 102]),
  ('sash', 'sash-c2cb307ccbfc.png', array[35, 94, 168, 123]),
  ('scarf', 'scarf-cb6273fd28fa.png', array[43, 98, 149, 47]),
  ('sprout', 'sprout-5e42e862e115.png', array[92, -54, 64, 57]),
  ('stethoscope', 'stethoscope-7d097dfa37f9.png', array[52, 87, 130, 117]),
  ('top-hat', 'top-hat-c51c540b4696.png', array[55, -63, 130, 93]),
  ('travel-pillow', 'travel-pillow-f95187c51d59.png', array[28, 94, 178, 60]),
  ('visor', 'visor-9ba7947ef25e.png', array[53, -5, 130, 42])
) as v(part, picture, picture_box)
where g.part = v.part;

alter table public.ghost_parts
  add constraint ghost_parts_picture_check check (picture ~ ('^' || part || '-[0-9a-f]{12}\.png$')),
  add constraint ghost_parts_picture_box_check check (
    (picture is null) = (picture_box is null)
    and (picture_box is null or (cardinality(picture_box) = 4 and picture_box[3] > 0 and picture_box[4] > 0))
  );

-- An action card's agent carries how it is dressed too, so the deck draws it dressed: as
-- 20261223900000_action_card_whole_text.sql's, with agent_appearance. Its result gains a column, which `create or
-- replace` can't do; an installed build reads the columns it knows by name and ignores the new one.
drop function public.my_pending_actions(uuid);
create function public.my_pending_actions(target_org uuid)
returns table (
  id uuid,
  thread_id uuid,
  agent_id uuid,
  agent_name text,
  agent_ghost text,
  agent_appearance jsonb,
  label text,
  preview text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.thread_id, a.agent_id, ag.name, ag.ghost, ag.appearance, a.label,
         coalesce(a.whole_text, (
           select p->>'preview' from jsonb_array_elements(m.parts) p
           where p->>'type' = 'action' and p->>'actionId' = a.id::text
           limit 1
         ), ''),
         a.created_at
  from public.agent_actions a
  join public.messages m on m.id = a.message_id
  left join public.agents ag on ag.id = a.agent_id
  where a.org_id = target_org
    and public.is_member(target_org)
    and a.status = 'pending'
    and m.state <> 'working'
    and (case when a.decider = 'requester' then a.requested_by = auth.uid() else public.is_owner(target_org) end)
    and public.thread_level(a.thread_id) <> 'none'
  order by a.created_at desc
  limit 100;
$$;
revoke execute on function public.my_pending_actions(uuid) from public, anon;
grant execute on function public.my_pending_actions(uuid) to authenticated;
