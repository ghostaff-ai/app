-- How far Dirección has grown in a space (docs/plans/ongoing/direccion-goes-after-you.md, «Two measures», decision 8): what
-- it knows of whoever the space is about and what the team does alone, counted from what is really there, so nothing is
-- earned by tapping. packages/shared/src/growth.ts turns the counts into two bars and one level.
--
-- It runs as whoever asks (security invoker): each table's own policies decide what they may count, so not even a
-- number tells anyone of an agent they can't see. Of someone else's space every count is 0.
--
-- Whoever doesn't want it hides it for themselves, in every space (rule 6: from «Tu cuenta», or asking Dirección); it
-- comes with the counts, so the app never draws a level to someone who hid it.
alter table public.profiles add column growth_shown boolean not null default true;

/** The caller sees Dirección's level and its bars, or not. */
create function public.show_growth(shown boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if shown is null then
    raise exception 'shown must be true or false' using errcode = '22023';
  end if;
  update public.profiles set growth_shown = shown, updated_at = now() where user_id = auth.uid();
  if not found then
    raise exception 'say who you are first' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.show_growth(boolean) from public, anon;
grant execute on function public.show_growth(boolean) to authenticated;

create function public.space_growth(target_org uuid)
returns table (notes integer, accounts integer, ways integer, agents integer, routines integer, rules integer, shown boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    -- «Lo que sabe»: the notes of the space's memory, the outside accounts that work, and the ways in someone did by hand
    -- (the rest are an account or a routine, counted as such).
    (select count(*)::integer from public.record_files f
      where f.org_id = target_org and f.path like 'memoria/empresa/%' and f.path ilike '%.md' and f.content is not null),
    (select count(distinct c.provider)::integer from public.connections c
      where c.org_id = target_org and c.kind <> 'ai' and c.status = 'ok'),
    (select count(*)::integer from public.ways_in w
      where w.org_id = target_org and w.answer = 'done'),
    -- «Lo que hace solo»: the agents besides Dirección, the scheduled tasks and questions running, and the kinds of
    -- decision an agent takes without waiting.
    (select count(*)::integer from public.agents a
      where a.org_id = target_org and not a.is_main),
    (select count(*)::integer from public.agent_routines r
      where r.org_id = target_org and not r.paused),
    (select count(*)::integer from public.agent_autonomy y
      where y.org_id = target_org and y.level in ('veto', 'alone')),
    coalesce((select p.growth_shown from public.profiles p where p.user_id = auth.uid()), true);
$$;

revoke execute on function public.space_growth(uuid) from public, anon;
grant execute on function public.space_growth(uuid) to authenticated;
