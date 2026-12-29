-- What an organisation's agents need in its Google Cloud, and what they can really reach (docs/plans/ongoing/customer-cloud-access.md,
-- «App, data», decision 8).
--
-- google_resources: one row per thing an agent needs (a project to launch queries in, a BigQuery dataset or table, a
-- bucket), declared by the agent when Google refuses it, by Dirección with an owner's yes, or by an owner in the app; with
-- no agent, one an owner added for nobody in particular. Declaring gives nothing: only the customer grants, in their own
-- Google Cloud. `access` is what the engine found asking Google as the very account that agent's runs use.
-- google_settings: the project the runs' queries are launched in and billed to, unless an agent's instructions name another.
--
-- Both are read by members (a resource of an agent, by who may see that agent) and changed only through the functions here.

create table public.google_settings (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  project text check (project ~ '^[a-z][a-z0-9-]{4,28}[a-z0-9]$'),
  updated_at timestamptz not null default now()
);

alter table public.google_settings enable row level security;
revoke all on public.google_settings from anon, authenticated;
grant select on public.google_settings to authenticated;

create policy "members read their organisation's google project"
  on public.google_settings for select to authenticated
  using (public.is_member(org_id));

create table public.google_resources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid,
  -- As packages/shared/src/googleResources.ts writes it: `project`, `project.dataset`, `project.dataset.table` or `gs://bucket`.
  resource text not null check (
    length(resource) <= 400
    and resource ~ '^([a-z][a-z0-9-]{4,28}[a-z0-9](\.[A-Za-z0-9_]+(\.[A-Za-z0-9_-]+)?)?|gs://[a-z0-9][a-z0-9._-]{1,220}[a-z0-9])$'
  ),
  -- A project is to launch queries; anything else, to read or to write too.
  needs text not null check (needs in ('query', 'read', 'write')),
  -- What for, in a line, from whoever asked.
  why text check (length(why) between 1 and 300),
  -- Null: the agent declared it itself.
  added_by uuid references auth.users (id) on delete set null,
  -- What the last check found; null before the first.
  access text check (access in ('none', 'missing', 'query', 'read', 'write')),
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique nulls not distinct (org_id, agent_id, resource),
  check ((needs = 'query') = (resource !~ '[./]')),
  -- Always in its agent's organisation.
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade
);

alter table public.google_resources enable row level security;
revoke all on public.google_resources from anon, authenticated;
grant select on public.google_resources to authenticated;

create policy "who may see an agent reads what it needs in google cloud"
  on public.google_resources for select to authenticated
  using (public.is_member(org_id) and (agent_id is null or public.agent_level(agent_id) <> 'none'));

/** An owner names the project the runs' queries are launched in, or none. */
create function public.set_google_project(target_org uuid, google_project text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner chooses the Google Cloud project' using errcode = '42501';
  end if;
  insert into public.google_settings (org_id, project) values (target_org, google_project)
  on conflict (org_id) do update set project = excluded.project, updated_at = now();
end;
$$;

revoke execute on function public.set_google_project(uuid, text) from public, anon;
grant execute on function public.set_google_project(uuid, text) to authenticated;

/**
 * Keeps one need, for both ways in. The same resource of the same agent again changes what it is needed for, and forgets
 * nothing Google said of it. At most 50 each, so an agent in a loop fills nobody's page.
 */
create function public.keep_google_resource(target_org uuid, target_agent uuid, what text, needed text, reason text, by_person uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  kept uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('google_resources:' || target_org::text, 0));
  if (select count(*) from public.google_resources r
      where r.org_id = target_org and r.agent_id is not distinct from target_agent and r.resource <> what) >= 50 then
    raise exception 'too many resources' using errcode = '54000';
  end if;
  insert into public.google_resources as g (org_id, agent_id, resource, needs, why, added_by)
  values (target_org, target_agent, what, needed, nullif(trim(reason), ''), by_person)
  on conflict (org_id, agent_id, resource) do update
    -- An agent asking again never takes away what a person said it needs.
    set needs = case when by_person is null and g.needs = 'write' then g.needs else excluded.needs end, why = coalesce(excluded.why, g.why)
  returning g.id into kept;
  return kept;
end;
$$;

revoke execute on function public.keep_google_resource(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;

/** An owner says what an agent needs, or with no agent, what they want checked. */
create function public.add_google_resource(target_org uuid, resource text, needs text, target_agent uuid default null, why text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner adds a Google Cloud resource' using errcode = '42501';
  end if;
  return public.keep_google_resource(target_org, target_agent, resource, needs, why, auth.uid());
end;
$$;

revoke execute on function public.add_google_resource(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.add_google_resource(uuid, text, text, uuid, text) to authenticated;

create function public.remove_google_resource(target_resource uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.google_resources r where r.id = target_resource and public.is_owner(r.org_id);
  if not found then
    raise exception 'only an owner removes a Google Cloud resource' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.remove_google_resource(uuid) from public, anon;
grant execute on function public.remove_google_resource(uuid) to authenticated;

/** An agent's run says what Google refused it (the engine, service role). It gives the agent nothing. */
create function public.declare_google_resource(target_agent uuid, resource text, needs text, why text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  select a.org_id into org from public.agents a where a.id = target_agent and a.google_access <> 'off';
  if not found then
    raise exception 'an agent with Google Cloud declares what it needs' using errcode = '42501';
  end if;
  return public.keep_google_resource(org, target_agent, resource, needs, why, null);
end;
$$;

revoke execute on function public.declare_google_resource(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.declare_google_resource(uuid, text, text, text) to service_role;
