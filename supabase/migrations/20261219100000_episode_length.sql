-- How long an episode is, kept with the person's place in it (escuchar.md): the programme's page draws a line of how
-- far they got. The player learns the length when the audio loads and sends it with the place. Added beside the
-- four-argument save_episode_progress, which builds already installed still call and which keeps the length known.

alter table public.episode_progress
  add column duration_ms integer check (duration_ms > 0);

create function public.save_episode_progress(episode uuid, position_ms integer, heard boolean, lang text, duration_ms integer)
returns public.episode_progress
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.episodes;
  r public.episode_progress;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into e from public.episodes where id = episode;
  if not found or public.agent_level(e.agent_id) = 'none' then
    raise exception 'episode not found' using errcode = 'P0002';
  end if;
  if position_ms is null or position_ms < 0 then
    raise exception 'a place in the episode is 0 or more' using errcode = '22023';
  end if;
  if lang is not null and lang !~ '^[a-z]{2}$' then
    raise exception 'a language is two letters' using errcode = '22023';
  end if;
  if duration_ms is not null and duration_ms <= 0 then
    raise exception 'a length is more than 0' using errcode = '22023';
  end if;
  insert into public.episode_progress as p (user_id, episode_id, org_id, position_ms, lang, heard, duration_ms, updated_at)
  values (auth.uid(), e.id, e.org_id, position_ms, lang, coalesce(heard, false), duration_ms, now())
  on conflict (user_id, episode_id) do update set
    position_ms = excluded.position_ms,
    lang = coalesce(excluded.lang, p.lang),
    heard = p.heard or excluded.heard,
    duration_ms = coalesce(excluded.duration_ms, p.duration_ms),
    updated_at = now()
  returning * into r;
  return r;
end;
$$;

revoke execute on function public.save_episode_progress(uuid, integer, boolean, text, integer) from public, anon;
grant execute on function public.save_episode_progress(uuid, integer, boolean, text, integer) to authenticated;
