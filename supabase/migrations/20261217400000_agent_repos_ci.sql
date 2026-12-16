-- An agent may start a repo's CI and change its workflows only when that repo says so
-- (docs/plans/ready/agents-run-ci.md). Both need `prs`, and both are off unless written:
-- - `ci`: {"start": {"<file>.yml": {"<input>": "<value it always carries>"}}, "rerun": {"<file>.yml": "<branch>"},
--   "rerun_prs": ["<file>.yml"]}.
--   The engine starts them for the run (apps/engine/src/ci.ts); the run's own token only reads Actions. `rerun`
--   is whose failed runs of a push to that branch it may start again, never `main` or `beta`, where a run deploys;
--   `rerun_prs`, whose runs of a pull request. Named, because a workflow may also deploy when one is merged.
-- - `workflows`: its token may push changes under .github/workflows/.
--   Whoever changes a workflow decides what CI runs, with the repo's secrets: a push of its own branch is enough to
--   start it. So such an agent has no web tools, no browser and only connected accounts named for it (none by default: an
--   unset list is every account, mail included). It is a net for what strangers write, not a wall: it keeps `Bash`,
--   and a phone if it has one.

create function public.agent_ci_valid(ci jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(ci) is distinct from 'object' then false
    when exists (select 1 from jsonb_object_keys(ci) as k (key) where k.key not in ('start', 'rerun', 'rerun_prs')) then false
    when jsonb_typeof(coalesce(ci -> 'start', '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(ci -> 'rerun', '{}'::jsonb)) <> 'object' then false
    when jsonb_typeof(coalesce(ci -> 'rerun_prs', '[]'::jsonb)) <> 'array' then false
    else
      (select count(*) <= 20 from jsonb_object_keys(coalesce(ci -> 'start', '{}'::jsonb)))
      and (select count(*) <= 20 from jsonb_object_keys(coalesce(ci -> 'rerun', '{}'::jsonb)))
      and jsonb_array_length(coalesce(ci -> 'rerun_prs', '[]'::jsonb)) <= 20
      and not exists (
        select 1
        from jsonb_array_elements(coalesce(ci -> 'rerun_prs', '[]'::jsonb)) as w (file)
        where jsonb_typeof(w.file) <> 'string' or (w.file #>> '{}') !~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}\.ya?ml$'
      )
      and not exists (
        select 1
        from jsonb_each(coalesce(ci -> 'start', '{}'::jsonb)) as w (file, inputs)
        where w.file !~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}\.ya?ml$'
          or case
            when jsonb_typeof(w.inputs) <> 'object' then true
            else exists (
              select 1
              from jsonb_each(w.inputs) as i (name, value)
              where i.name !~ '^[A-Za-z_][A-Za-z0-9_-]{0,99}$' or jsonb_typeof(i.value) <> 'string'
            )
          end
      )
      and not exists (
        select 1
        from jsonb_each(coalesce(ci -> 'rerun', '{}'::jsonb)) as w (file, branch)
        where w.file !~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}\.ya?ml$'
          or jsonb_typeof(w.branch) <> 'string'
          or (w.branch #>> '{}') !~ '^[A-Za-z0-9_][A-Za-z0-9_./-]{0,199}$'
          or (w.branch #>> '{}') in ('main', 'beta')
      )
  end;
$$;

create or replace function public.agent_repos_valid(repos jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(repos) = 'array'
    and jsonb_array_length(repos) <= 10
    and not exists (
      select 1
      from jsonb_array_elements(repos) as r (item)
      where jsonb_typeof(r.item) <> 'object'
        or exists (select 1 from jsonb_object_keys(r.item) as k (key) where k.key not in ('repo', 'write', 'main', 'prs', 'ci', 'workflows'))
        or coalesce(jsonb_typeof(r.item -> 'repo'), '') <> 'string'
        or coalesce(r.item ->> 'repo', '') !~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'
        or coalesce(jsonb_typeof(r.item -> 'write'), '') <> 'boolean'
        or (r.item ? 'main' and jsonb_typeof(r.item -> 'main') <> 'boolean')
        or (coalesce((r.item ->> 'main')::boolean, false) and not (r.item ->> 'write')::boolean)
        or (r.item ? 'prs' and jsonb_typeof(r.item -> 'prs') <> 'boolean')
        or (coalesce((r.item ->> 'prs')::boolean, false) and not (r.item ->> 'write')::boolean)
        or (r.item ? 'ci' and not public.agent_ci_valid(r.item -> 'ci'))
        or (r.item ? 'ci' and not coalesce((r.item ->> 'prs')::boolean, false))
        or (r.item ? 'workflows' and jsonb_typeof(r.item -> 'workflows') <> 'boolean')
        or (coalesce((r.item ->> 'workflows')::boolean, false) and not coalesce((r.item ->> 'prs')::boolean, false))
    )
    and (select count(distinct lower(r.item ->> 'repo')) from jsonb_array_elements(repos) as r (item)) = jsonb_array_length(repos);
$$;

-- Whether it changes no repo's workflows, or has nothing that reads the web (a tool with or without a pattern, or a browser) and its accounts named.
create function public.agent_workflows_apart(repos jsonb, tools text[], browser boolean, accounts text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not exists (
      select 1
      from jsonb_array_elements(case when jsonb_typeof(repos) = 'array' then repos else '[]'::jsonb end) as r (item)
      where case when jsonb_typeof(r.item) = 'object' then coalesce(r.item -> 'workflows' = 'true'::jsonb, false) else false end
    )
    or (not browser and accounts is not null and tools is not null and not exists (select 1 from unnest(tools) as t (tool) where t.tool ~ '^(WebFetch|WebSearch)(\(|$)'));
$$;

alter table public.agents
  add constraint agents_workflows_apart check (public.agent_workflows_apart(repos, tools, browser, accounts));
