-- The plan sees the work (docs/plans/ongoing/plan-sees-the-work.md, slice 2): what the engine reads of a source's
-- GitHub repo (its commits, pull requests and road runs) and the phase that gives a mirrored task. Members read
-- their organisation's rows; only the engine writes them.

alter table public.plan_sources
  -- The branch to read, by its name (`release/1.0`, never `refs/heads/…`); null for the repo's default.
  add column branch text check (branch ~ '^[^[:space:]]+$' and branch !~ '\.\.' and branch !~ '^(refs/|/)'),
  -- The ways a change reaches the environment: `{ name, workflow, job, paths }`. The engine checks each one. Null
  -- until set: a source whose roads are not set has no evidence read; `[]` says nothing deploys.
  add column roads jsonb check (jsonb_typeof(roads) = 'array'),
  -- The environment a change arrives at once every road of its own is reached.
  add column done_env text not null default 'beta' check (done_env ~ '^[a-z0-9-]{1,40}$'),
  -- The branch last read, written with `head_sha`.
  add column head_branch text,
  -- The evidence syncs that failed in a row, and when the last did: the engine waits 2^(failures-1) minutes, an hour
  -- at most, before it reads the source's evidence again. Back to none on a sync without failure.
  add column evidence_failures integer not null default 0 check (evidence_failures >= 0),
  add column evidence_failed_at timestamptz,
  add constraint plan_sources_evidence_failures check ((evidence_failures = 0) = (evidence_failed_at is null));

-- Every commit of the branch's first-parent history the engine walked, linked to a plan or not.
create table public.code_commits (
  org_id uuid not null,
  repo text not null,
  sha text not null,
  -- Its place on the branch, growing from 1.
  seq bigint not null check (seq > 0),
  committed_at timestamptz not null,
  -- Its author's GitHub account, else their git name; null when GitHub gives neither.
  author text,
  -- Its first line.
  message text not null check (char_length(message) <= 200),
  -- The pull request it merged; null for a direct push.
  pr integer check (pr > 0),
  -- The plans it is linked to, by their file name without `.md`.
  plans text[] not null default '{}',
  -- The names of the roads that apply to it.
  roads text[] not null default '{}',
  -- When every one of its roads was reached; null until then.
  reached_at timestamptz,
  primary key (org_id, repo, sha),
  unique (org_id, repo, seq),
  foreign key (org_id, repo) references public.plan_sources (org_id, repo) on delete cascade
);

-- code_phase asks for the commits linked to one plan (`plans @> array[…]`) over a history that only grows.
create index code_commits_plans on public.code_commits using gin (plans);
-- Every tick asks for the commits not in beta yet, in their order: few, among a history that only grows.
create index code_commits_pending on public.code_commits (org_id, repo, seq) where reached_at is null;

-- Every open pull request the engine read, linked to a plan or not, and those it saw close.
create table public.code_pulls (
  org_id uuid not null,
  repo text not null,
  number integer not null check (number > 0),
  title text not null,
  head_sha text not null,
  plans text[] not null default '{}',
  open boolean not null,
  updated_at timestamptz not null,
  primary key (org_id, repo, number),
  foreign key (org_id, repo) references public.plan_sources (org_id, repo) on delete cascade
);

-- Each road the engine followed: the last run that proved it (the commit it ran at, its place on the branch, the run;
-- all null until one did), and when the newest run it read completed, so a run is judged once.
create table public.code_roads (
  org_id uuid not null,
  repo text not null,
  road text not null,
  sha text,
  seq bigint check (seq > 0),
  run_id bigint,
  run_at timestamptz,
  judged_at timestamptz,
  primary key (org_id, repo, road),
  constraint code_roads_proved check (num_nulls(sha, seq, run_id, run_at) in (0, 4)),
  foreign key (org_id, repo) references public.plan_sources (org_id, repo) on delete cascade
);

alter table public.code_commits enable row level security;
alter table public.code_pulls enable row level security;
alter table public.code_roads enable row level security;

create policy "members read their organisation's commits"
  on public.code_commits for select to authenticated
  using (public.is_member(org_id));
create policy "members read their organisation's pull requests"
  on public.code_pulls for select to authenticated
  using (public.is_member(org_id));
create policy "members read their organisation's road runs"
  on public.code_roads for select to authenticated
  using (public.is_member(org_id));

revoke all on public.code_commits, public.code_pulls, public.code_roads from anon;
revoke insert, update, delete, truncate on public.code_commits, public.code_pulls, public.code_roads from authenticated;
grant select on public.code_commits, public.code_pulls, public.code_roads to authenticated;

-- A mirrored task's phase, from the commits linked to its plan: null without a source or such a commit; the branch
-- the engine read while one of them has not reached the environment; the environment's name once all have. A
-- computed field like mirror_shown, reading as its caller, so a member gets it from their own organisation's rows.
create function public.code_phase(t public.plan_tasks)
returns text
language sql
stable
set search_path = ''
as $$
  select case when bool_and(c.reached_at is not null) then s.done_env else s.head_branch end
    from public.plan_sources s
    join public.code_commits c on c.org_id = s.org_id and c.repo = s.repo
   where s.org_id = t.org_id and s.repo = t.source_repo and c.plans @> array[t.source_plan]
   group by s.done_env, s.head_branch
$$;

revoke execute on function public.code_phase(public.plan_tasks) from public, anon;
grant execute on function public.code_phase(public.plan_tasks) to authenticated, service_role;
