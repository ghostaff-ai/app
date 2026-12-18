-- Escuchar (docs/plans/ongoing/escuchar.md): the programmes an agent publishes, their episodes, and how far each
-- person has listened. An agent publishes an episode (apps/engine/src/episodes.ts): from its run's outbox, or with
-- publicar_episodio in its chat; the engine creates the programme with its first episode. Only the engine writes
-- programmes and episodes. Whoever may see the agent reads them, as its trays; whoever may talk to it renames a
-- programme or deletes an episode, an agent never does. Each person's place and «heard» are theirs alone.
--
-- An episode's audios are files of the agent's chat in the «voice-notes» bucket (<org>/<chat>/<file>), so the
-- bucket's read policy (can_hear_voice_note) covers them as it covers the chat's audios.

create table public.programs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  agent_id uuid not null,
  -- The name the agent publishes under, lower-cased: how its next episode finds the programme, even renamed.
  key text not null check (length(key) between 1 and 80),
  -- The name people read; they may rename it.
  name text not null check (length(name) between 1 and 80),
  description text check (length(description) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_id, key),
  -- What episodes point at, so an episode is always in its programme's organisation and agent.
  unique (id, org_id, agent_id),
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade
);

create index programs_org on public.programs (org_id);

create table public.episodes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  program_id uuid not null,
  agent_id uuid not null,
  title text not null check (length(title) between 1 and 120),
  published_on date not null,
  summary text not null check (length(summary) between 1 and 400),
  -- One per language, the first the default: [{"lang": "es", "path": "<org>/<chat>/<file>", "mediaType": "audio/mpeg"}].
  audios jsonb not null check (jsonb_typeof(audios) = 'array' and jsonb_array_length(audios) between 1 and 3),
  -- The script's path in the record (podcast/episodes/….md), shown as «Guion».
  script_path text check (length(script_path) between 1 and 300),
  -- The decision the episode ends with: its file name in por-decidir/, as decisions.record_id.
  decision_record_id text check (decision_record_id ~ '^[a-z0-9][a-z0-9-]*$'),
  created_at timestamptz not null default now(),
  -- Published again (a run retried): the same episode, its fields replaced.
  unique (program_id, published_on, title),
  foreign key (program_id, org_id, agent_id) references public.programs (id, org_id, agent_id) on delete cascade
);

create index episodes_program on public.episodes (program_id, published_on desc);

create table public.episode_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  episode_id uuid not null references public.episodes (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  position_ms integer not null default 0 check (position_ms >= 0),
  lang text check (lang ~ '^[a-z]{2}$'),
  heard boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);

alter table public.programs enable row level security;
alter table public.episodes enable row level security;
alter table public.episode_progress enable row level security;

create policy "who may see an agent reads its programmes"
  on public.programs for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

create policy "who may see an agent reads its episodes"
  on public.episodes for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

create policy "a person reads their own place in an episode"
  on public.episode_progress for select to authenticated
  using (
    user_id = auth.uid()
    and exists (select 1 from public.episodes e where e.id = episode_id and public.agent_level(e.agent_id) <> 'none')
  );

revoke insert, update, delete on public.programs, public.episodes, public.episode_progress from anon, authenticated;
grant select on public.programs, public.episodes, public.episode_progress to authenticated;

-- A person renames a programme of an agent they may talk to.
create function public.rename_program(program uuid, new_name text)
returns public.programs
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.programs;
  clean text := trim(coalesce(new_name, ''));
begin
  select * into p from public.programs where id = program for update;
  if not found or public.agent_level(p.agent_id) = 'none' then
    raise exception 'program not found' using errcode = 'P0002';
  end if;
  if public.agent_level(p.agent_id) <> 'talk' then
    raise exception 'only who may talk to the agent renames its programmes' using errcode = '42501';
  end if;
  if length(clean) not between 1 and 80 then
    raise exception 'a programme''s name has 1 to 80 characters' using errcode = '22023';
  end if;
  update public.programs set name = clean, updated_at = now() where id = program returning * into p;
  return p;
end;
$$;

revoke execute on function public.rename_program(uuid, text) from public, anon;
grant execute on function public.rename_program(uuid, text) to authenticated;

-- A person deletes an episode of an agent they may talk to. The programme stays, even with none left: the agent's
-- next episode goes into it. Its audios stay in the agent's chat folder, as its chat's do.
create function public.delete_episode(episode uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.episodes;
begin
  select * into e from public.episodes where id = episode for update;
  if not found or public.agent_level(e.agent_id) = 'none' then
    raise exception 'episode not found' using errcode = 'P0002';
  end if;
  if public.agent_level(e.agent_id) <> 'talk' then
    raise exception 'only who may talk to the agent deletes its episodes' using errcode = '42501';
  end if;
  delete from public.episodes where id = episode;
end;
$$;

revoke execute on function public.delete_episode(uuid) from public, anon;
grant execute on function public.delete_episode(uuid) to authenticated;

-- Where the signed-in person is in an episode, and whether they heard it: saved while it plays. Heard stays heard.
create function public.save_episode_progress(episode uuid, position_ms integer, heard boolean default false, lang text default null)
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
  insert into public.episode_progress as p (user_id, episode_id, org_id, position_ms, lang, heard, updated_at)
  values (auth.uid(), e.id, e.org_id, position_ms, lang, coalesce(heard, false), now())
  on conflict (user_id, episode_id) do update set
    position_ms = excluded.position_ms,
    lang = coalesce(excluded.lang, p.lang),
    heard = p.heard or excluded.heard,
    updated_at = now()
  returning * into r;
  return r;
end;
$$;

revoke execute on function public.save_episode_progress(uuid, integer, boolean, text) from public, anon;
grant execute on function public.save_episode_progress(uuid, integer, boolean, text) to authenticated;

-- The engine publishes an episode for an agent (apps/engine/src/episodes.ts): the programme by its key, made with
-- the first episode; the episode by its programme, date and title, replaced when published again. One statement
-- each, so two runs of the same agent never make the programme twice. Each audio is a file of the agent's
-- organisation. The service role only.
create function public.publish_episode(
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
  is_new boolean;
  item jsonb;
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
  end loop;

  insert into public.programs as x (org_id, agent_id, key, name, description)
  values (a.org_id, a.id, lower(trim(program_name)), trim(program_name), nullif(trim(coalesce(program_description, '')), ''))
  on conflict (agent_id, key) do update set
    description = coalesce(excluded.description, x.description),
    updated_at = now()
  returning * into p;

  insert into public.episodes as x (org_id, program_id, agent_id, title, published_on, summary, audios, script_path, decision_record_id)
  values (a.org_id, p.id, a.id, trim(episode_title), episode_date, trim(episode_summary), episode_audios, episode_script, episode_decision)
  on conflict (program_id, published_on, title) do update set
    summary = excluded.summary,
    audios = excluded.audios,
    script_path = excluded.script_path,
    decision_record_id = excluded.decision_record_id
  returning x.id, (x.xmax = 0) into episode, is_new;

  return jsonb_build_object('programId', p.id, 'episodeId', episode, 'created', is_new);
end;
$$;

revoke execute on function public.publish_episode(uuid, text, text, text, date, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.publish_episode(uuid, text, text, text, date, text, jsonb, text, text) to service_role;
