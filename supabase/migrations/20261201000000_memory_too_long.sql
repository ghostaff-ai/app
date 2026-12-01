-- A note of the memory that is in the record but over the size limit (docs/plans/ongoing/memory-note-over-limit.md).
-- Until now the tick's projection left it out with only a line in its log, and forgot a note that grew
-- past the limit: neither the person nor the agents learned it existed. Now it keeps a row, so the app
-- lists it («Demasiado larga para leerla: pártela») and the agents' turn names it.
--
-- For such a row `sha` is the record's blob (the long one: the sync reads it again only when it
-- changes), `content` the last version that fitted ('' when none did), and `updated_at` and
-- `updated_by` that version's. The limit itself (`memories.content`'s check, agent-memory.md
-- decision 6) does not change.

alter table public.memories
  add column too_long integer check (too_long is null or too_long > 10240);

comment on column public.memories.too_long is
  'The file''s length in the record when it is over the limit, so its content is an older version or empty; null when content is the file.';

-- The sync's write for such files: their blob and length, keeping whatever content the row had. One
-- statement, so a chat turn's write in between is never half overwritten. The engine's only.
create function public.mark_memories_too_long(target_org uuid, target_agent uuid, files jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.memories (org_id, store, agent_id, path, content, sha, too_long)
  select target_org,
         case when target_agent is null then 'empresa' else 'agente' end,
         target_agent,
         f.path,
         '',
         f.sha,
         f.too_long
  from jsonb_to_recordset(files) as f(path text, sha text, too_long integer)
  on conflict on constraint memories_key do update
    set sha = excluded.sha, too_long = excluded.too_long;
$$;

revoke execute on function public.mark_memories_too_long(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.mark_memories_too_long(uuid, uuid, jsonb) to service_role;
