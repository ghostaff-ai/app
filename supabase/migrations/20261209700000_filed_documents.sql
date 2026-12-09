-- A file filed in the organisation's memory opens from its note (docs/plans/ongoing/business-brain.md
-- PR 2, direccion-files-everything.md «The note links the original»). Dirección files what reaches it
-- in `memoria/empresa/`, which every member reads, and links the original there as
-- `[factura.pdf](/documentos/<org>/<thread>/<message>/<name>)`. Until now only who may read the chat
-- opened the file: a member who couldn't read it saw the note and not what it was about.
--
-- Now a member also opens a file the organisation's memory links: a note of the engine's copy of the
-- record (`record_files`) under `memoria/empresa/` whose text holds that exact link. An agent's own
-- memory (`memoria/agentes/<slug>/`) opens nothing: only its agent's readers see it. Same signature,
-- so the storage policy and every installed app keep working.

create or replace function public.can_read_document(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
      then coalesce((
        select public.thread_level(m.thread_id) <> 'none'
        from public.messages m
        where m.id = split_part(object_name, '/', 3)::uuid
          and m.org_id = split_part(object_name, '/', 1)::uuid
          and m.deleted_at is null
      ), false)
      or (
        public.is_member(split_part(object_name, '/', 1)::uuid)
        and exists (
          select 1
          from public.record_files f
          where f.org_id = split_part(object_name, '/', 1)::uuid
            and f.path like 'memoria/empresa/%'
            -- The link whole, up to its closing parenthesis: «…/factura.pdf» doesn't open «…/factura.pdf.bak».
            and strpos(f.content, '(/documentos/' || object_name || ')') > 0
        )
      )
    else false
  end;
$$;
