-- The organisation's plan (docs/plans/ongoing/roadmap.md, PR 1): milestones that group tasks, from its
-- record's `plan/hitos/<id>.yaml` and `plan/tareas/<id>.yaml`. The engine projects each file here,
-- already read and checked (packages/shared/src/record/plan.ts), on every sync and right after each
-- change it commits for a person or an agent. Every member reads them; only the engine writes the rows
-- (a person's change goes through the engine, which checks the member and commits to the record).

create table public.plan_milestones (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The file's name without `.yaml`: what a task's `milestone` and the engine's routes name.
  record_id text not null check (record_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title text not null check (length(title) between 1 and 120),
  -- `mes`: the month it belongs to.
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- `para`: the day it should be done by.
  due date,
  explanation text check (length(explanation) <= 600),
  closed boolean not null default false,
  -- Dirección's line on whether it gets there.
  note text check (length(note) <= 300),
  proposal boolean not null default false,
  proposed_by text check (length(proposed_by) <= 120),
  doubt text check (length(doubt) <= 300),
  -- {"kind": "audio", "messageId": "…", "by": "…", "date": "2026-12-17", "card": null}, as the app reads it.
  origin jsonb check (origin is null or jsonb_typeof(origin) = 'object'),
  -- The file's blob the row comes from: what the sync compares to read it again only when it changes.
  sha text not null,
  updated_at timestamptz not null default now(),
  unique (org_id, record_id)
);

create table public.plan_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  record_id text not null check (record_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title text not null check (length(title) between 1 and 200),
  state text not null check (state in ('todo', 'doing', 'done')),
  -- `quien` as the file writes it: an agent by its folder, a person by their name.
  owner_kind text check (owner_kind in ('agent', 'person')),
  owner_name text check (length(owner_name) between 1 and 120),
  -- The agent or the member it names, resolved by the sync; null when none of the organisation's is.
  agent_id uuid,
  person_id uuid,
  -- `hito`: a milestone's record_id; one that no longer exists reads as none.
  milestone text check (milestone ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  due date,
  notes text check (length(notes) <= 2000),
  proposal boolean not null default false,
  proposed_by text check (length(proposed_by) <= 120),
  doubt text check (length(doubt) <= 300),
  origin jsonb check (origin is null or jsonb_typeof(origin) = 'object'),
  -- `creada` and `hecha`: days.
  created date,
  done date,
  -- When its agent was given the task (the wake, roadmap.md PR 3): claimed once, null again when the agent changes.
  agent_told_at timestamptz,
  sha text not null,
  updated_at timestamptz not null default now(),
  unique (org_id, record_id),
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete set null (agent_id),
  foreign key (org_id, person_id) references public.memberships (org_id, user_id) on delete set null (person_id),
  constraint plan_tasks_owner check (
    (owner_kind is null) = (owner_name is null)
    and (agent_id is null or owner_kind = 'agent')
    and (person_id is null or owner_kind = 'person')
  )
);

create index plan_tasks_agent on public.plan_tasks (agent_id) where agent_id is not null;

-- A task given to another agent, or to none, has not been told to it yet.
create function public.plan_tasks_agent_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.agent_id is distinct from old.agent_id then
    new.agent_told_at := null;
  end if;
  return new;
end;
$$;

create trigger plan_tasks_agent_changed
  before update on public.plan_tasks
  for each row execute function public.plan_tasks_agent_changed();

alter table public.plan_milestones enable row level security;
alter table public.plan_tasks enable row level security;

create policy "members read their organisation's milestones"
  on public.plan_milestones for select to authenticated
  using (public.is_member(org_id));

create policy "members read their organisation's tasks"
  on public.plan_tasks for select to authenticated
  using (public.is_member(org_id));

revoke insert, update, delete, truncate on public.plan_milestones, public.plan_tasks from anon, authenticated;
grant select on public.plan_milestones, public.plan_tasks to authenticated;
