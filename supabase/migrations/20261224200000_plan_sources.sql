-- The plan sees the work (docs/plans/ongoing/plan-sees-the-work.md, slice 1): the code repos whose plan
-- files the organisation's plan mirrors, and on each mirrored task which plan it comes from. Members read
-- their organisation's sources; only the engine writes them. Nothing shows until a source's `shown` is true.

create table public.plan_sources (
  org_id uuid not null references public.organizations (id) on delete cascade,
  repo text not null check (repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  -- The repo's folder of plans, with `ideas/`, `ready/` and `ongoing/` in it.
  plans_dir text not null default 'docs/plans',
  -- A mirrored task is seen only once its source is shown.
  shown boolean not null default false,
  -- The last commit mirrored, and when; null until the first one.
  head_sha text,
  mirrored_at timestamptz,
  primary key (org_id, repo)
);

alter table public.plan_sources enable row level security;

create policy "members read their organisation's plan sources"
  on public.plan_sources for select to authenticated
  using (public.is_member(org_id));

revoke all on public.plan_sources from anon;
revoke insert, update, delete, truncate on public.plan_sources from authenticated;
grant select on public.plan_sources to authenticated;

-- The record file's `fuente`. A mirrored task is its repo and plan file name, never its own id.
alter table public.plan_tasks
  add column source_repo text,
  -- The plan's file name without `.md`.
  add column source_plan text check (source_plan ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  -- The folder the plan is in; `retirado` once its file is gone from the repo.
  add column source_stage text check (source_stage in ('ideas', 'ready', 'ongoing', 'retirado')),
  add constraint plan_tasks_source check (num_nulls(source_repo, source_plan, source_stage) in (0, 3)),
  add constraint plan_tasks_source_plan_once unique (org_id, source_repo, source_plan);

-- Whether a task is seen (the app's isMirrorShown): one of the plan's own always; a mirrored one only from a
-- shown source, while its plan is ready or ongoing, or once done. A computed field PostgREST filters by: the
-- engine wakes nobody for a hidden task.
create function public.mirror_shown(t public.plan_tasks)
returns boolean
language sql
stable
set search_path = ''
as $$
  select t.source_repo is null
    or (
      (t.source_stage in ('ready', 'ongoing') or t.state = 'done')
      and exists (select 1 from public.plan_sources s where s.org_id = t.org_id and s.repo = t.source_repo and s.shown)
    )
$$;

revoke execute on function public.mirror_shown(public.plan_tasks) from public, anon, authenticated;
grant execute on function public.mirror_shown(public.plan_tasks) to service_role;
