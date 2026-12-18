-- Agents make images (docs/plans/ongoing/agent-images.md): what an organisation's generated images are made with, how
-- many a day it allows, and each one generated with how it was made. The engine generates them (apps/engine/src/images.ts)
-- through Google's image model on Vertex AI in an EU region, as the organisation's own Google Cloud account, in the
-- project an owner names here; or with the organisation's OpenAI key when it names none and has one.
--
-- image_settings: one row per organisation, read by its members, changed only through set_image_settings (an owner, or
-- the main agent's proposal an owner approved, which runs as that owner).
-- image_generations: one row per image asked for, written only by the engine (service role). Claiming a row is how the
-- daily cap holds: claim_image_generation counts the day's and inserts under one lock per organisation, so two agents
-- asking at once can't both pass the last free place. A failed generation frees its place.

create table public.image_settings (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  -- The Google Cloud project images are generated in and billed to; null: none named.
  project text check (project ~ '^[a-z][a-z0-9-]{4,28}[a-z0-9]$'),
  daily_cap integer not null default 20 check (daily_cap between 0 and 200),
  updated_at timestamptz not null default now()
);

alter table public.image_settings enable row level security;
revoke all on public.image_settings from anon, authenticated;
grant select on public.image_settings to authenticated;

create policy image_settings_members_read on public.image_settings
  for select to authenticated
  using (public.is_member(org_id));

create table public.image_generations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid references public.agents (id) on delete set null,
  maker text not null check (maker in ('google', 'openai')),
  model text not null check (length(model) between 1 and 80),
  prompt text not null check (length(prompt) between 1 and 4000),
  -- The pictures it was made from, as the agent named them: [{"path": "...", "from": "chat"}].
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  state text not null default 'claimed' check (state in ('claimed', 'done', 'failed')),
  -- Where the image is kept: «<bucket>/<path>», once done.
  stored_at text check (length(stored_at) between 1 and 500),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index image_generations_org_day on public.image_generations (org_id, created_at desc);

alter table public.image_generations enable row level security;
revoke all on public.image_generations from anon, authenticated;
grant select on public.image_generations to authenticated;

-- Who may see the agent reads what it generated; an image no agent asked for any more (agent removed), the owners.
create policy image_generations_who_sees_the_agent_reads on public.image_generations
  for select to authenticated
  using (
    case when agent_id is null then public.is_owner(org_id)
         else public.is_member(org_id) and public.agent_level(agent_id) <> 'none' end
  );

-- The day a cap counts, Madrid's, as the agents' other daily limits.
create function public.image_day_start(at timestamptz)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select (date_trunc('day', at at time zone 'Europe/Madrid')) at time zone 'Europe/Madrid';
$$;

-- An owner names the project and the cap. A null project leaves generation to the organisation's OpenAI key, if any.
create function public.set_image_settings(target_org uuid, image_project text, cap integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner chooses how the organisation makes images' using errcode = '42501';
  end if;
  if image_project is not null and image_project !~ '^[a-z][a-z0-9-]{4,28}[a-z0-9]$' then
    raise exception 'a Google Cloud project id is 6 to 30 lower-case letters, digits and hyphens' using errcode = '22023';
  end if;
  if cap is null or cap < 0 or cap > 200 then
    raise exception 'the daily cap is between 0 and 200' using errcode = '22023';
  end if;
  insert into public.image_settings (org_id, project, daily_cap, updated_at)
  values (target_org, image_project, cap, now())
  on conflict (org_id) do update set project = excluded.project, daily_cap = excluded.daily_cap, updated_at = now();
end;
$$;

revoke execute on function public.set_image_settings(uuid, text, integer) from public, anon;
grant execute on function public.set_image_settings(uuid, text, integer) to authenticated;

-- A place for one image today, or null when the day's cap is reached. Done or still being made counts; failed doesn't.
create function public.claim_image_generation(target_org uuid, target_agent uuid, image_maker text, image_model text, image_prompt text, image_sources jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap integer;
  used integer;
  claimed uuid;
begin
  if target_agent is not null and not exists (select 1 from public.agents a where a.id = target_agent and a.org_id = target_org) then
    raise exception 'the agent is not the organisation''s' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('image_generations:' || target_org::text, 0));
  select coalesce((select s.daily_cap from public.image_settings s where s.org_id = target_org), 20) into cap;
  select count(*) into used
  from public.image_generations g
  where g.org_id = target_org and g.state <> 'failed' and g.created_at >= public.image_day_start(now());
  if used >= cap then
    return null;
  end if;
  insert into public.image_generations (org_id, agent_id, maker, model, prompt, sources)
  values (target_org, target_agent, image_maker, image_model, left(image_prompt, 4000), coalesce(image_sources, '[]'::jsonb))
  returning id into claimed;
  return claimed;
end;
$$;

revoke execute on function public.claim_image_generation(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.claim_image_generation(uuid, uuid, text, text, text, jsonb) to service_role;

revoke execute on function public.image_day_start(timestamptz) from public, anon;
grant execute on function public.image_day_start(timestamptz) to authenticated, service_role;
