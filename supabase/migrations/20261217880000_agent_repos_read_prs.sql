-- An agent may read a repo's pull requests and CI without writing anything in it: `prs` no longer needs `write`
-- (20261128970000_agent_repos_prs.sql), and without it the run's token only reads (apps/engine/src/githubApp.ts,
-- `prs-read`). `ci` and `workflows`, which needed `write` through `prs`, now ask for both.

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
        or (r.item ? 'ci' and not public.agent_ci_valid(r.item -> 'ci'))
        or (r.item ? 'ci' and not ((r.item ->> 'write')::boolean and coalesce((r.item ->> 'prs')::boolean, false)))
        or (r.item ? 'workflows' and jsonb_typeof(r.item -> 'workflows') <> 'boolean')
        or (coalesce((r.item ->> 'workflows')::boolean, false) and not ((r.item ->> 'write')::boolean and coalesce((r.item ->> 'prs')::boolean, false)))
    )
    and (select count(distinct lower(r.item ->> 'repo')) from jsonb_array_elements(repos) as r (item)) = jsonb_array_length(repos);
$$;
