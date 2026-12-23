-- An episode's audio is heard by whoever may see the episode (docs/decisions/escuchar.md). The «voice-notes» bucket's
-- read rule went only by the message a file is named after, and a run's episode takes its audios, so no message ever
-- holds them: the episode was listed and nobody could play it (docs/incidents/2026-12-23-episodes-not-heard.md).
-- A chat's audio keeps its rule: its message, not deleted, in a chat the person may read.

-- The rule looks an episode up by its audio's path.
create index episodes_audios on public.episodes using gin (audios jsonb_path_ops);

create or replace function public.can_hear_voice_note(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$'
      then exists (
        select 1
        from public.messages m
        where m.id = split_part(split_part(object_name, '/', 3), '.', 1)::uuid
          and m.org_id = split_part(object_name, '/', 1)::uuid
          and m.deleted_at is null
          and public.thread_level(m.thread_id) <> 'none'
      ) or exists (
        select 1
        from public.episodes e
        where e.audios @> jsonb_build_array(jsonb_build_object('path', object_name))
          and e.org_id = split_part(object_name, '/', 1)::uuid
          and public.agent_level(e.agent_id) <> 'none'
      )
    else false
  end;
$$;
