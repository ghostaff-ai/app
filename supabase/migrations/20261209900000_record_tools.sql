-- The chat hand's view of the record (docs/plans/ongoing/every-agent-answers-in-chat.md, PR 3): a chat
-- turn lists a folder of the record's copy (`record_files`, 20261201800000_record_files.sql) and
-- searches its text, for the tools `listar_registro` and `buscar_en_registro` (recordTools.ts). Read
-- only, and the engine's only: it reads for an agent of the organisation it was given, as a run of
-- that agent clones the record whole. Members read the copy through its row-level security instead.

/** Whether `folder` names a folder of the record: '' for its root, or a path ending in '/' that never climbs out. */
create function public.is_record_folder(folder text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select folder is not null and (folder = '' or (folder ~ '^[^/]+(/[^/]+)*/$' and folder !~ '(^|/)\.\.?/'));
$$;

/**
 * A folder's direct contents in the copy: each file, and each subfolder with how many files it holds
 * however deep; folders first, then by name. `has_text` is false for a file listed without its text
 * (a binary, or over 1 MB), and for a folder holding any such file.
 */
create function public.list_record_folder(target_org uuid, folder text default '', max_rows integer default 500)
returns table (name text, is_folder boolean, files integer, size bigint, updated_at timestamptz, has_text boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_record_folder(folder) then
    raise exception 'a folder of the record is empty or ends in /, and never climbs out' using errcode = '22023';
  end if;
  return query
    with inside as (
      select substr(f.path, length(folder) + 1) as rest, f.size, f.updated_at, f.content is not null as has_text
      from public.record_files f
      where f.org_id = target_org and starts_with(f.path, folder)
    )
    select split_part(i.rest, '/', 1), position('/' in i.rest) > 0, count(*)::integer, sum(i.size)::bigint, max(i.updated_at), bool_and(i.has_text)
    from inside i
    group by 1, 2
    order by 2 desc, 1
    limit least(greatest(max_rows, 1), 1000);
end;
$$;

revoke execute on function public.list_record_folder(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.list_record_folder(uuid, text, integer) to service_role;

/**
 * The lines of the copy's text files under `folder` that contain `needle`, in any case, taken
 * literally (no wildcards): each with its file and line number, by path and line, `max` at most.
 */
create function public.search_record_files(target_org uuid, needle text, folder text default '', max integer default 50)
returns table (path text, line_no integer, line text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pattern text;
begin
  if not public.is_record_folder(folder) then
    raise exception 'a folder of the record is empty or ends in /, and never climbs out' using errcode = '22023';
  end if;
  if needle is null or length(btrim(needle)) < 2 then
    raise exception 'search for two characters or more' using errcode = '22023';
  end if;
  pattern := '%' || replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select f.path::text, l.n::integer, left(l.line, 300)
    from public.record_files f
    cross join lateral unnest(string_to_array(f.content, E'\n')) with ordinality as l(line, n)
    where f.org_id = target_org
      and starts_with(f.path, folder)
      and f.content is not null
      and f.content ilike pattern
      and l.line ilike pattern
    order by f.path, l.n
    limit least(greatest(max, 1), 200);
end;
$$;

revoke execute on function public.search_record_files(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.search_record_files(uuid, text, text, integer) to service_role;
revoke execute on function public.is_record_folder(text) from public, anon, authenticated;
grant execute on function public.is_record_folder(text) to service_role;
