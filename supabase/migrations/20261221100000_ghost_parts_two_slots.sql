-- Two slots, head and body (Álvaro, 2026-12-21: «the neck is also the body»). The neck slot of
-- 20261220200001_ghost_parts_three_slots.sql merges into the body: a ghost wears at most one part on its head and one
-- on its body, so any two go together. The same list as APPEARANCE_SLOTS in packages/shared/src/appearance.ts.
--
-- Looks already saved with a neck part and a body part keep the body part (Álvaro): appearance_in_two_slots below.
-- Breaking for the builds with three slots: they still draw every look, but saving a neck part fails with the error
-- below. Only the team uses the app today, so that is accepted (Álvaro, 2026-12-21).
--
-- Also the first five parts of the second batch (Álvaro's picks, 2026-12-21): a party hat on the head; a bow tie, a
-- camera, a waistcoat and a cape on the body. Their files are in supabase/storage/ghost-parts/.

-- one statement per part, so design/blender/slots.py reads where each one is
alter table public.ghost_parts drop constraint ghost_parts_slot_check;
update public.ghost_parts set slot = 'body' where part = 'collar-tie';
update public.ghost_parts set slot = 'body' where part = 'scarf';
update public.ghost_parts set slot = 'body' where part = 'badge';
alter table public.ghost_parts add constraint ghost_parts_slot_check check (slot in ('head', 'body'));

insert into public.ghost_parts (part, slot, name, position, model, model_bytes) values
  ('party-hat', 'head', 'Gorro de fiesta', 35, 'party-hat-9871030165dc.glb', 139412),
  ('bow-tie', 'body', 'Pajarita', 85, 'bow-tie-3c17735edd89.glb', 128596),
  ('camera', 'body', 'Cámara', 90, 'camera-abc18430a55e.glb', 271592),
  ('waistcoat', 'body', 'Chaleco', 95, 'waistcoat-ae084ec2452e.glb', 397096),
  ('cape', 'body', 'Capa', 100, 'cape-105e763cfdbc.glb', 391916);

-- A look as stored, in two slots: the head's part, and the body's, which is the body part when there is one, else the
-- neck's (a badge or a pocket in the first day's «chest» counts as the body's too). Anything that is not a look of
-- parts is returned as it is.
create function public.appearance_in_two_slots(appearance jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(appearance) <> 'object' or jsonb_typeof(appearance -> 'parts') is distinct from 'object' then appearance
    else jsonb_build_object('parts', jsonb_strip_nulls(jsonb_build_object(
      'head', appearance #> '{parts,head}',
      'body', coalesce(appearance #> '{parts,body}', appearance #> '{parts,chest}', appearance #> '{parts,neck}'))))
  end
$$;
revoke execute on function public.appearance_in_two_slots(jsonb) from public, anon, authenticated, service_role;

update public.agents
set appearance = public.appearance_in_two_slots(appearance)
where appearance is not null and appearance is distinct from public.appearance_in_two_slots(appearance);

-- As before, but only head and body: a neck part, sent by a build with three slots, is refused with words that say
-- why, never moved to the body without a word.
create or replace function public.set_agent_appearance(target_agent uuid, appearance jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
  worn record;
begin
  select a.org_id into target_org from public.agents a where a.id = target_agent;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner changes how an agent looks' using errcode = '42501';
  end if;
  if appearance is not null then
    if jsonb_typeof(appearance) <> 'object'
       or jsonb_typeof(appearance -> 'parts') is distinct from 'object'
       or exists (select 1 from jsonb_object_keys(appearance) k where k <> 'parts') then
      raise exception 'an appearance is {"parts": {slot: part}}' using errcode = '22023';
    end if;
    for worn in select key, value from jsonb_each(appearance -> 'parts') loop
      if worn.key in ('neck', 'chest') then
        raise exception 'there is no % slot any more: the neck is part of the body, one part for the head and one for the body', worn.key
          using errcode = '22023', hint = 'update the app';
      end if;
      if jsonb_typeof(worn.value) <> 'string'
         or not exists (select 1 from public.ghost_parts g where g.part = worn.value #>> '{}' and g.slot = worn.key) then
        raise exception 'no part % for slot %', worn.value, worn.key using errcode = '22023';
      end if;
    end loop;
  end if;
  update public.agents set appearance = set_agent_appearance.appearance where id = target_agent;
end;
$$;
