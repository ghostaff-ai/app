-- A programme's cover (agent-images.md, slice 3): an image its agent posted in one of its chats, a file of the
-- «documents» bucket (<org>/<chat>/<message>/<file>). The agent asks for it as a decision with the image on the card
-- and sets it once a person says yes (the engine's `poner_portada`, as the service role); a person who may talk to
-- the agent changes it later with set_program_cover. Whoever sees the programme sees its cover, even when the
-- image was posted in a chat they don't see.

alter table public.programs
  add column cover text check (cover ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$');

-- The path of the image in `image_message`, when it is a message of `agent` in organisation `org`; else null.
create function public.agent_image_path(org uuid, agent uuid, image_message uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select part->>'path'
  from public.messages m, jsonb_array_elements(m.parts) part
  where m.id = image_message
    and m.org_id = org
    and m.author_kind = 'agent'
    and m.author_agent = agent
    and m.deleted_at is null
    and part->>'type' = 'document'
    and part->>'mediaType' in ('image/png', 'image/jpeg', 'image/webp')
    and part->>'path' like org::text || '/%'
  limit 1;
$$;

revoke execute on function public.agent_image_path(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.agent_image_path(uuid, uuid, uuid) to service_role;

-- A person who may talk to the agent gives its programme another of the agent's images as its cover.
create function public.set_program_cover(program uuid, image_message uuid)
returns public.programs
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.programs;
  path text;
begin
  select * into p from public.programs where id = program for update;
  if not found or public.agent_level(p.agent_id) = 'none' then
    raise exception 'program not found' using errcode = 'P0002';
  end if;
  if public.agent_level(p.agent_id) <> 'talk' then
    raise exception 'only who may talk to the agent changes its programmes'' covers' using errcode = '42501';
  end if;
  path := public.agent_image_path(p.org_id, p.agent_id, image_message);
  if path is null then
    raise exception 'the cover is an image the programme''s agent posted' using errcode = '22023';
  end if;
  update public.programs set cover = path, updated_at = now() where id = program returning * into p;
  return p;
end;
$$;

revoke execute on function public.set_program_cover(uuid, uuid) from public, anon;
grant execute on function public.set_program_cover(uuid, uuid) to authenticated;

-- The chat files' read rule, plus: a programme's cover, for whoever sees the programme's agent.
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
      or exists (
        select 1
        from public.programs p
        where p.cover = object_name
          and p.org_id = split_part(object_name, '/', 1)::uuid
          and public.agent_level(p.agent_id) <> 'none'
      )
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
