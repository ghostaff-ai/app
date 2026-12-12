-- Bringing a chat's export into General (docs/plans/ongoing/chat-import.md, Álvaro 2026-12-12): an owner
-- imports what people said in Telegram, with its dates and its authors, so the agents can search it.
--
-- `import_key` marks an imported message («telegram:<chat>:<message>») and keeps it from coming in twice. It is
-- history, not news: whatever tells someone of a new message, or has an agent act on one, leaves out those
-- that have it. search_thread_messages doesn't, so it is found.

alter table public.messages
  add column import_key text check (import_key ~ '^[a-z]{2,20}:-?[0-9A-Za-z_]{1,64}:-?[0-9A-Za-z_]{1,64}$');

create unique index messages_imported_once on public.messages (org_id, import_key) where import_key is not null;

-- Writing --------------------------------------------------------------------------------

/**
 * Writes one imported message in the organisation's General, or finds it: the same key is never written twice.
 * Found, it keeps its words (a transcript, a deletion) and only changes who signs it, so importing again with a
 * sender matched to someone else repairs it. Returns the message's id, `new_id` when it was written now.
 * `item`: key, at, author (a member's id, or null) and name (how a sender who is no member signs).
 * Its callers check who may.
 */
create function public.put_imported_message(target_org uuid, item jsonb, new_id uuid, new_parts jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  said_at timestamptz := (item->>'at')::timestamptz;
  author uuid := (item->>'author')::uuid;
  signs text := left(trim(coalesce(item->>'name', '')), 80);
  found_id uuid;
begin
  if item->>'key' is null then
    raise exception 'an imported message has a key' using errcode = '22023';
  end if;
  -- A minute's grace for the clock of the computer that made the export.
  if said_at is null or said_at < '2000-01-01' or said_at > now() + interval '1 minute' then
    raise exception 'an imported message has the date it was written' using errcode = '22023';
  end if;
  if author is not null then
    select m.display_name into signs from public.memberships m where m.org_id = target_org and m.user_id = author;
    if not found then
      raise exception 'the author is not a member of this organisation' using errcode = '22023';
    end if;
  elsif signs = '' then
    raise exception 'an imported message says who wrote it' using errcode = '22023';
  end if;

  insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts, created_at, import_key)
  values (new_id, public.general_chat(target_org), target_org, 'person', author, signs, new_parts, said_at, item->>'key')
  on conflict (org_id, import_key) where import_key is not null do nothing
  returning id into found_id;
  if found_id is not null then
    return found_id;
  end if;

  select m.id into found_id from public.messages m where m.org_id = target_org and m.import_key = item->>'key';
  update public.messages m set author_user = author, author_name = signs
  where m.id = found_id and (m.author_user, m.author_name) is distinct from (author, signs);
  return found_id;
end;
$$;

revoke execute on function public.put_imported_message(uuid, jsonb, uuid, jsonb) from public, anon, authenticated;

/**
 * An owner brings a batch of texts (put_imported_message's items, each with its `text`) into General.
 * Returns how many were new.
 */
create function public.import_chat_messages(target_org uuid, batch jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  words text;
  new_id uuid;
  added integer := 0;
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner imports a chat' using errcode = '42501';
  end if;
  if batch is null or jsonb_typeof(batch) <> 'array' or jsonb_array_length(batch) > 500 then
    raise exception 'a list of up to 500 messages is required' using errcode = '22023';
  end if;
  for item in select * from jsonb_array_elements(batch) loop
    words := trim(coalesce(item->>'text', ''));
    if words = '' or length(words) > 8000 then
      raise exception 'a message of up to 8000 characters is required' using errcode = '22023';
    end if;
    new_id := gen_random_uuid();
    if public.put_imported_message(target_org, item, new_id, jsonb_build_array(jsonb_build_object('type', 'text', 'text', words))) = new_id then
      added := added + 1;
    end if;
  end loop;
  return added;
end;
$$;

revoke execute on function public.import_chat_messages(uuid, jsonb) from public, anon;
grant execute on function public.import_chat_messages(uuid, jsonb) to authenticated;

/**
 * The same for one voice note, whose audio the engine has just stored for `new_id` (it runs this with the
 * service role, for `importer`). Returns the note's message: another id than `new_id` when it was already in.
 */
create function public.import_voice_note(importer uuid, target_org uuid, item jsonb, new_id uuid, voice jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = importer and m.role = 'owner') then
    raise exception 'only an owner imports a chat' using errcode = '42501';
  end if;
  if new_id is null or voice->>'type' is distinct from 'voice' then
    raise exception 'a voice note is required' using errcode = '22023';
  end if;
  return public.put_imported_message(target_org, item, new_id, jsonb_build_array(voice));
end;
$$;

revoke execute on function public.import_voice_note(uuid, uuid, jsonb, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.import_voice_note(uuid, uuid, jsonb, uuid, jsonb) to service_role;

/**
 * What is already in of one chat (`prefix`, «telegram:<chat>:»), for its owner's screen: which messages, who each
 * is signed by, and how a voice note's transcription went (null for a text, or a message since deleted).
 */
create function public.imported_messages(target_org uuid, prefix text)
returns table (import_key text, author_user uuid, author_name text, transcription text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner imports a chat' using errcode = '42501';
  end if;
  return query
    select m.import_key, m.author_user, m.author_name,
           (select p->>'transcription' from jsonb_array_elements(m.parts) p where p->>'type' = 'voice' limit 1)
    from public.messages m
    where m.org_id = target_org and m.import_key is not null and starts_with(m.import_key, prefix)
    order by m.import_key;
end;
$$;

revoke execute on function public.imported_messages(uuid, text) from public, anon;
grant execute on function public.imported_messages(uuid, text) to authenticated;

-- History, not news ------------------------------------------------------------------------

-- As 20261212800000_stop_reply.sql's: an imported message is no news either.
drop trigger messages_notify on public.messages;
create trigger messages_notify
  after insert or update of state on public.messages
  for each row
  when (new.stopped_at is null and new.import_key is null)
  execute function public.messages_notify();

/** As 20261209100000_agent_drafts.sql's; unread looks at the newest message written here, never at an imported one. */
create or replace function public.my_threads(target_org uuid, target_agent uuid default null)
returns table (
  id uuid,
  kind text,
  agent_id uuid,
  title text,
  created_at timestamptz,
  last_message_at timestamptz,
  last_author text,
  last_text text,
  last_voice_ms integer,
  unread boolean,
  following boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id, t.kind, t.agent_id, t.title, t.created_at, t.last_message_at,
         lm.author_name, lm.text, lm.voice_ms,
         coalesce(news.author_user is distinct from auth.uid()
                  and coalesce(news.finished_at, news.created_at) > coalesce(r.read_at, '-infinity'), false),
         public.follows_thread(t.id, auth.uid())
  from public.threads t
  left join public.thread_reads r on r.thread_id = t.id and r.user_id = auth.uid()
  left join lateral (
    select m.author_name,
           (select string_agg(p->>'text', ' ') from jsonb_array_elements(m.parts) p where p->>'type' = 'text') as text,
           (select round((p->>'durationMs')::numeric)::integer from jsonb_array_elements(m.parts) p
            where p->>'type' = 'voice' and jsonb_typeof(p->'durationMs') = 'number' limit 1) as voice_ms
    from public.messages m
    where m.thread_id = t.id
    order by m.created_at desc
    limit 1
  ) lm on true
  left join lateral (
    select m.author_user, m.created_at, m.finished_at
    from public.messages m
    where m.thread_id = t.id and m.import_key is null
    order by m.created_at desc
    limit 1
  ) news on true
  where t.org_id = target_org and t.kind <> 'draft' and (target_agent is null or t.agent_id = target_agent)
  order by t.last_message_at desc
  limit 200;
$$;

/** As 20261128910000_general_digests.sql's, less what was imported: no summary is written for a past day. */
create or replace function public.general_digests_due(since timestamptz, until timestamptz)
returns table (org_id uuid, thread_id uuid, day date)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct t.org_id, t.id, (m.created_at at time zone 'Europe/Madrid')::date as day
  from public.threads t
  join public.messages m on m.thread_id = t.id
  where t.kind = 'general'
    and m.import_key is null
    and m.created_at >= since and m.created_at < until
    and not exists (
      select 1 from public.general_digests d
      where d.org_id = t.org_id and d.day = (m.created_at at time zone 'Europe/Madrid')::date
    )
  order by day, t.org_id;
$$;
