-- Dress your ghost (docs/plans/ongoing/ghost-creator.md): an agent's ghost can be the base ghost wearing parts, at
-- most one in each slot (head, neck, chest, body), set by an owner on its sheet or by approving its main agent's proposal
-- (settings_agent_appearance, rule 6), through set_agent_appearance.
--
-- - agents.appearance, beside `ghost`, not instead of it: null is the agent drawn as its `ghost`, as before, so the
--   apps people have installed keep working. Shape: {"parts": {"head": "beret", "neck": "scarf"}}.
-- - public.ghost_parts, the parts there are and the slot of each: the same list as APPEARANCE_PARTS in
--   packages/shared/src/appearance.ts (apps/engine/test/ghostParts.db.test.ts fails when they differ). A new part is
--   a row here, in a migration of its own. Not an organisation's data: one list for everyone, read only by
--   set_agent_appearance and the engine.

create table public.ghost_parts (
  part text primary key,
  slot text not null check (slot in ('head', 'neck', 'chest', 'body'))
);
alter table public.ghost_parts enable row level security;
revoke all on public.ghost_parts from anon, authenticated;

insert into public.ghost_parts (part, slot) values
  ('bun', 'head'),
  ('beret', 'head'),
  ('headphones', 'head'),
  ('collar-tie', 'neck'),
  ('scarf', 'neck'),
  ('badge', 'chest'),
  ('pocket', 'chest'),
  ('jacket', 'body');

alter table public.agents add column appearance jsonb;

-- Refuses (22023) anything but {"parts": {...}} with known parts, each in its own slot: an unknown part is an error
-- to show, never dropped without a word.
create function public.set_agent_appearance(target_agent uuid, appearance jsonb)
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
      if jsonb_typeof(worn.value) <> 'string'
         or not exists (select 1 from public.ghost_parts g where g.part = worn.value #>> '{}' and g.slot = worn.key) then
        raise exception 'no part % for slot %', worn.value, worn.key using errcode = '22023';
      end if;
    end loop;
  end if;
  update public.agents set appearance = set_agent_appearance.appearance where id = target_agent;
end;
$$;
revoke execute on function public.set_agent_appearance(uuid, jsonb) from public, anon;
grant execute on function public.set_agent_appearance(uuid, jsonb) to authenticated;
