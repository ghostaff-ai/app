-- Episodes are numbered, and their audios come in sections (escuchar.md, decisions 6 and 7; Álvaro, 2026-12-22).
--
-- A number is given once, in the order episodes are published in their programme, and never again: a deleted
-- episode's number is not reused, nor do the others move. The programme keeps the last one given.
--
-- Sections travel inside each audio, as every language has its own times:
-- {"lang": "es", "path": …, "mediaType": …, "sections": [{"name": "Lo que se rompió", "topic": "Dos alertas", "startMs": 95200}]}.
-- publish_episode keeps its signature: an engine that sends none still publishes.

alter table public.programs add column last_number integer not null default 0 check (last_number >= 0);
alter table public.episodes add column number integer check (number > 0);

update public.episodes e set number = n.number
from (
  select id, row_number() over (partition by program_id order by published_on, created_at, id) as number
  from public.episodes
) n
where n.id = e.id;
update public.programs p set last_number = coalesce((select max(number) from public.episodes e where e.program_id = p.id), 0);

alter table public.episodes alter column number set not null;
-- Checked when a statement ends, so one update may number a programme's episodes again.
alter table public.episodes add constraint episodes_program_number unique (program_id, number) deferrable initially immediate;

create or replace function public.publish_episode(
  target_agent uuid,
  program_name text,
  program_description text,
  episode_title text,
  episode_date date,
  episode_summary text,
  episode_audios jsonb,
  episode_script text default null,
  episode_decision text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  p public.programs;
  episode uuid;
  is_new boolean := false;
  item jsonb;
  section jsonb;
  previous integer;
begin
  select * into a from public.agents where id = target_agent;
  if not found then
    raise exception 'agent not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(episode_audios) <> 'array' then
    raise exception 'audios is a list' using errcode = '22023';
  end if;
  for item in select * from jsonb_array_elements(episode_audios) loop
    if coalesce(item->>'path', '') not like a.org_id::text || '/%' or coalesce(item->>'lang', '') !~ '^[a-z]{2}$' then
      raise exception 'an audio is a file of the agent''s organisation, with its language' using errcode = '22023';
    end if;
    if item ? 'sections' then
      if jsonb_typeof(item->'sections') <> 'array' then
        raise exception 'sections is a list' using errcode = '22023';
      end if;
      previous := null;
      for section in select * from jsonb_array_elements(item->'sections') loop
        if length(coalesce(section->>'name', '')) not between 1 and 40
          or length(coalesce(section->>'topic', '')) > 50
          or coalesce(section->>'startMs', '') !~ '^[0-9]{1,9}$' then
          raise exception 'a section has a name, a short topic and its start in milliseconds' using errcode = '22023';
        end if;
        if (previous is null and (section->>'startMs')::integer <> 0)
          or (section->>'startMs')::integer <= previous then
          raise exception 'the first section starts at 0 and each one after the last' using errcode = '22023';
        end if;
        previous := (section->>'startMs')::integer;
      end loop;
    end if;
  end loop;

  -- This also locks the programme until the end, so two runs publishing at once take one number each.
  insert into public.programs as x (org_id, agent_id, key, name, description)
  values (a.org_id, a.id, lower(trim(program_name)), trim(program_name), nullif(trim(coalesce(program_description, '')), ''))
  on conflict (agent_id, key) do update set
    description = coalesce(excluded.description, x.description),
    updated_at = now()
  returning * into p;

  update public.episodes set
    summary = trim(episode_summary),
    audios = episode_audios,
    script_path = episode_script,
    decision_record_id = episode_decision
  where program_id = p.id and published_on = episode_date and title = trim(episode_title)
  returning id into episode;

  if episode is null then
    is_new := true;
    update public.programs set last_number = last_number + 1 where id = p.id returning * into p;
    insert into public.episodes (org_id, program_id, agent_id, number, title, published_on, summary, audios, script_path, decision_record_id)
    values (a.org_id, p.id, a.id, p.last_number, trim(episode_title), episode_date, trim(episode_summary), episode_audios, episode_script, episode_decision)
    returning id into episode;
  end if;

  return jsonb_build_object('programId', p.id, 'episodeId', episode, 'created', is_new);
end;
$$;
