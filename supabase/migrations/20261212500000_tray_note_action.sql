-- A tray action can ask for words («Yo hubiera puesto…», `pide_nota: true` in the agent's file, `needsNote`
-- in trays.actions): the app opens the note box for it, and the database refuses it without a note, so an
-- older app that sends it bare gets a plain error instead of an answer that says nothing.

/** As 20261209950000_trays.sql's, refusing an action that needs a note without one. */
create or replace function public.answer_tray_item(item uuid, action text, note text default null)
returns public.tray_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.tray_items;
  signer text;
begin
  select * into i from public.tray_items where id = item for update;
  if not found or public.agent_level(i.agent_id) = 'none' then
    -- Same error either way: who may not see the agent learns nothing about the item.
    raise exception 'tray item not found' using errcode = 'P0002';
  end if;
  if public.agent_level(i.agent_id) <> 'talk' then
    raise exception 'only who may talk to the agent answers its trays' using errcode = '42501';
  end if;
  if i.answer is not null then
    raise exception 'tray item already answered' using errcode = '22023';
  end if;
  if not exists (select 1 from public.trays t, jsonb_array_elements(t.actions) a where t.id = i.tray_id and a->>'id' = action) then
    raise exception 'not one of the tray''s actions' using errcode = '22023';
  end if;
  if nullif(trim(coalesce(note, '')), '') is null and exists (
    select 1 from public.trays t, jsonb_array_elements(t.actions) a
    where t.id = i.tray_id and a->>'id' = action and a->'needsNote' = 'true'::jsonb
  ) then
    raise exception 'this answer needs a note' using errcode = '22023';
  end if;
  if length(coalesce(note, '')) > 2000 then
    raise exception 'note too long' using errcode = '22001';
  end if;

  select m.display_name into signer
  from public.memberships m
  where m.org_id = i.org_id and m.user_id = auth.uid();

  update public.tray_items set
    answer = action,
    answer_note = nullif(trim(note), ''),
    answered_by = auth.uid(),
    answered_by_name = signer,
    answered_at = now(),
    written_back_at = null
  where id = item
  returning * into i;

  return i;
end;
$$;

