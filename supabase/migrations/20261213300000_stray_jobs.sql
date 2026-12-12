-- No invisible agents (docs/plans/ongoing/agent-sheet.md, slice 4). An agent of the legacy engine
-- (ghostaff-ai/agents) asks the engine before it starts, and reports when it ends, as its own service
-- account. One whose account no agent row names has no place in Ghostaff: the engine refuses it and notes
-- it here, under the organisation whose other agents' accounts live in the same Google Cloud project, so
-- Dirección's daily review names it. The engine's alone: no person reads or writes it.

create table public.stray_jobs (
  -- The job's service account, lowercased.
  identity text primary key check (identity = lower(identity) and length(identity) between 3 and 320),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The agent's slug, as the job says it (agents.slug's form).
  slug text check (slug ~ '^[a-z][a-z0-9_-]{0,40}$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Attempts, a job's retries included.
  times integer not null default 1 check (times > 0)
);

create index stray_jobs_org on public.stray_jobs (org_id, last_seen_at desc);

alter table public.stray_jobs enable row level security;
revoke all on public.stray_jobs from anon, authenticated;

/**
 * Notes a job that asked or reported as `caller` without an agent row: under the one organisation whose
 * agents' job accounts share its Google Cloud project (the part after the @), or nowhere when none or
 * several do. Returns that organisation, or null. A caller an agent row names is not stray: null.
 */
create function public.note_stray_job(caller text, slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text := lower(trim(caller));
  orgs uuid[];
begin
  if who !~ '^[^@\s]+@[^@\s]+$' then
    raise exception 'caller must be an account' using errcode = '22023';
  end if;
  if exists (select 1 from public.agents a where lower(a.job_identity) = who) then
    return null;
  end if;
  select array_agg(distinct a.org_id) into orgs
  from public.agents a
  where a.job_identity is not null and split_part(lower(a.job_identity), '@', 2) = split_part(who, '@', 2);
  if orgs is null or cardinality(orgs) <> 1 then
    return null;
  end if;
  insert into public.stray_jobs (identity, org_id, slug)
  values (who, orgs[1], case when note_stray_job.slug ~ '^[a-z][a-z0-9_-]{0,40}$' then note_stray_job.slug end)
  on conflict (identity) do update
    set org_id = excluded.org_id,
        slug = coalesce(excluded.slug, public.stray_jobs.slug),
        last_seen_at = now(),
        times = public.stray_jobs.times + 1;
  return orgs[1];
end;
$$;

revoke execute on function public.note_stray_job(text, text) from public, anon, authenticated;
grant execute on function public.note_stray_job(text, text) to service_role;
