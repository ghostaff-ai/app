-- One copy of the organisation's record (docs/plans/ready/every-agent-answers-in-chat.md, decisions 5
-- and 7, PR 1). The record (git) is the master; `record_files` is the engine's only copy of it: every
-- file at the record's head, its text when it is text of 1 MB at most. The tick's sync (`syncOrg`,
-- recordFiles.ts) fills it incrementally by blob sha, on GitHub and on our record store alike; a
-- memory write upserts its own file after its commit.
--
-- It replaces `memories` (20261127900000_memories.sql, 20261128600000_agent_memories.sql): the
-- organisation's memory is the rows under `memoria/empresa/`, each agent's under
-- `memoria/agentes/<slug>/`. The memory's rules (1,000 files and 10 kB per file in each store, who may
-- write where) stay rules on writing, in the engine's memory tools, not a second table.

create table public.record_files (
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The file's path in the record, e.g. `contabilidad/2026.beancount`. Byte order ("C") so a folder's
  -- files are a prefix range of the primary key (`path like 'memoria/empresa/%'`).
  path text collate "C" not null check (
    path ~ '^[^/]+(/[^/]+)*$'
    and path !~ '(^|/)\.\.?(/|$)'
    and length(path) <= 1024
  ),
  -- Its text: valid UTF-8 with no NUL, 1 MB at most. Null for a binary or a bigger file, which is
  -- listed with its size; reading it means going deep (decision 5).
  content text check (content is null or octet_length(content) <= 1048576),
  -- The file's blob in the record: what the sync compares, and what a memory write starts from.
  sha text not null,
  -- The blob's size in bytes, whether or not its content is kept.
  size bigint not null check (size >= 0),
  updated_at timestamptz not null default now(),
  -- Who changed it last, as a memory write's commit signs it («Secretaría (por Ana)»); null when it
  -- came from the record another way.
  updated_by text,
  -- The agent a file belongs to by its folder, `agentes/<slug>/…` (its work and instructions) or
  -- `memoria/agentes/<slug>/…` (its memory): who may not see that agent does not read them.
  agent_slug text generated always as (substring(path from '^(?:memoria/)?agentes/([^/]+)/')) stored,
  primary key (org_id, path)
);

-- The commit the copy was last synced at: a sync that finds the same head reads nothing more.
alter table public.organizations add column record_head text;

-- Reading -----------------------------------------------------------------------------------------
-- Every member reads the organisation's record, as every run of every agent clones it whole; an
-- agent's own folders follow the agent: whoever may not see it (`agent_level` 'none') reads neither
-- its instructions nor its memory, as with `agents` and the memory before this.

/**
 * Whether the signed-in person may read a file of the organisation's record whose agent folder is
 * `target_slug` (null when the file is in no agent's folder): a member, who may see that agent when
 * one has the slug. False for anyone outside the organisation, so it says nothing of its agents.
 */
create function public.can_read_record_file(target_org uuid, target_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_member(target_org) and (target_slug is null or not exists (
    select 1 from public.agents a
    where a.org_id = target_org and a.slug = target_slug and public.agent_level(a.id) = 'none'
  ));
$$;

revoke execute on function public.can_read_record_file(uuid, text) from public, anon;
grant execute on function public.can_read_record_file(uuid, text) to authenticated;

alter table public.record_files enable row level security;

revoke all on public.record_files from anon, authenticated;
grant select on public.record_files to authenticated;

create policy "members read their organisation's record"
  on public.record_files for select to authenticated
  using (public.can_read_record_file(org_id, agent_slug));

-- Today's memory, copied in under its folder --------------------------------------------------------
-- Same blob shas, so the first sync fetches none of them again. A store of an agent without a slug
-- had no folder and could not exist; every agent has one since 20261128600000.

insert into public.record_files (org_id, path, content, sha, size, updated_at, updated_by)
select m.org_id,
       case when m.store = 'empresa' then 'memoria/empresa/' || m.path else 'memoria/agentes/' || a.slug || '/' || m.path end,
       m.content, m.sha, octet_length(m.content), m.updated_at, m.updated_by
from public.memories m
left join public.agents a on a.id = m.agent_id
where m.store = 'empresa' or a.slug is not null
on conflict (org_id, path) do nothing;

-- The memory's search, over the copy ----------------------------------------------------------------
-- As `search_memories` and `search_agent_memories` were: the Markdown files of one store (a folder
-- under `memoria/`) whose path inside it or text holds every word, newest first. The engine's only.

create function public.search_record_memory(target_org uuid, folder text, words text[], max integer default 20)
returns table (path text, content text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if folder is null or folder !~ '^memoria/([^/]+/)+$' or folder ~ '(^|/)\.\.?/' then
    raise exception 'a memory store is a folder under memoria/, ending in /' using errcode = '22023';
  end if;
  return query
    select substr(f.path, length(folder) + 1), f.content, f.updated_at
    from public.record_files f
    where f.org_id = target_org
      and starts_with(f.path, folder)
      and f.content is not null
      and lower(f.path) like '%.md'
      and coalesce(array_length(words, 1), 0) > 0
      and not exists (
        select 1 from unnest(words) w
        where position(lower(w) in lower(substr(f.path, length(folder) + 1) || E'\n' || f.content)) = 0
      )
    order by f.updated_at desc
    limit least(greatest(max, 1), 50);
end;
$$;

revoke execute on function public.search_record_memory(uuid, text, text[], integer) from public, anon, authenticated;
grant execute on function public.search_record_memory(uuid, text, text[], integer) to service_role;

drop function public.search_memories(uuid, text, text[], integer);
drop function public.search_agent_memories(uuid, text[], integer);
drop table public.memories;

-- App builds from before this read `memories` straight (listMemories and the rest in
-- @ghostaff/shared/services): the same rows, read from the copy, so they keep working (AGENTS.md,
-- «Breaking changes»). The caller's row-level security on `record_files` and `agents` applies.
-- Drop it once no supported build reads it.
create view public.memories with (security_invoker = true) as
select f.org_id,
       case when f.agent_slug is null then 'empresa' else 'agente' end as store,
       a.id as agent_id,
       case when f.agent_slug is null then substr(f.path, length('memoria/empresa/') + 1)
            else substr(f.path, length('memoria/agentes/') + length(f.agent_slug) + 2) end as path,
       f.content,
       f.sha,
       f.updated_at,
       f.updated_by
from public.record_files f
left join public.agents a on a.org_id = f.org_id and a.slug = f.agent_slug
where f.content is not null
  and lower(f.path) like '%.md'
  and f.path !~ '(^|/)\.'
  and (starts_with(f.path, 'memoria/empresa/') or (starts_with(f.path, 'memoria/agentes/') and a.id is not null));

revoke all on public.memories from anon, authenticated;
grant select on public.memories to authenticated;
