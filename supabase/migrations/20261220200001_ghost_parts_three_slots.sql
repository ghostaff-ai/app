-- Three slots, no more (Álvaro, 2026-12-20): head, neck and body. The badge goes at the neck and the pocket on the
-- body; the «chest» slot of 20261220100000_agent_appearance.sql is gone. The same list as APPEARANCE_PARTS in
-- packages/shared/src/appearance.ts.
--
-- An app still on the first day's build (a beta, updated over the air) may send {"chest": "badge"}:
-- set_agent_appearance takes it as the part's own slot, so its saves keep working, except a pairing that now shares a
-- slot (a badge with a scarf, a pocket with a jacket), refused as two parts for one slot. Looks already saved with
-- «chest» are read the same way by appearanceFrom, so no stored row is rewritten.

update public.ghost_parts set slot = 'neck' where part = 'badge';
update public.ghost_parts set slot = 'body' where part = 'pocket';
alter table public.ghost_parts drop constraint ghost_parts_slot_check;
alter table public.ghost_parts add constraint ghost_parts_slot_check check (slot in ('head', 'neck', 'body'));

create or replace function public.set_agent_appearance(target_agent uuid, appearance jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
  worn record;
  parts jsonb := '{}'::jsonb;
  to_slot text;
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
    -- the first day's «chest» last, so a part named for its own slot wins the check below
    for worn in select key, value from jsonb_each(appearance -> 'parts') order by key = 'chest' loop
      to_slot := worn.key;
      if to_slot = 'chest' and jsonb_typeof(worn.value) = 'string' then
        select g.slot into to_slot from public.ghost_parts g where g.part = worn.value #>> '{}' and g.part in ('badge', 'pocket');
        to_slot := coalesce(to_slot, 'chest');
      end if;
      if jsonb_typeof(worn.value) <> 'string'
         or not exists (select 1 from public.ghost_parts g where g.part = worn.value #>> '{}' and g.slot = to_slot) then
        raise exception 'no part % for slot %', worn.value, worn.key using errcode = '22023';
      end if;
      if parts ? to_slot then
        raise exception 'two parts for slot %', to_slot using errcode = '22023';
      end if;
      parts := parts || jsonb_build_object(to_slot, worn.value);
    end loop;
    appearance := jsonb_build_object('parts', parts);
  end if;
  update public.agents set appearance = set_agent_appearance.appearance where id = target_agent;
end;
$$;
