-- Searching a whole chat (chat-like-whatsapp.md, phase 4). The app searched only the messages it had loaded: a long
-- chat opens with its newest 300. The words may come in any order, whole or in part, without minding accents or
-- capitals; a voice note is found by its transcript, a text part like any other. Newest first, a page at a time.
--
-- Security invoker: it reads messages under their own policy, so whoever may not read the chat finds nothing in it.
-- No index of its own: messages_thread_time already gives the chat's messages newest first, and the search stops at
-- its page. A text index would be written on every step of a reply, to save at most the reading of one chat.

create function public.search_messages(
  target_thread uuid,
  query text,
  -- Where to go on from. Without before_id, that very moment counts too: a page may have ended between two of it.
  before_at timestamptz default null,
  before_id uuid default null,
  max_found integer default 30
)
returns setof public.messages
language sql
stable
security invoker
set search_path = ''
as $$
  with asked as (
    select array_agg(w) as words
    from regexp_split_to_table(lower(regexp_replace(normalize(query, nfd), U&'[\0300-\036F]', '', 'g')), '\s+') w
    where w <> ''
  )
  select m.*
  from asked
  join public.messages m on m.thread_id = target_thread
  cross join lateral (
    select lower(regexp_replace(normalize(string_agg(p.part ->> 'text', ' ' order by p.n), nfd), U&'[\0300-\036F]', '', 'g')) as words
    from jsonb_array_elements(m.parts) with ordinality p (part, n)
    where p.part ->> 'type' = 'text'
  ) said
  where asked.words is not null
    and m.deleted_at is null
    and (
      before_at is null
      or m.created_at < before_at
      or (m.created_at = before_at and (before_id is null or m.id < before_id))
    )
    and said.words is not null
    and not exists (select 1 from unnest(asked.words) w where strpos(said.words, w) = 0)
  order by m.created_at desc, m.id desc
  limit least(greatest(max_found, 1), 100);
$$;
revoke execute on function public.search_messages(uuid, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.search_messages(uuid, text, timestamptz, uuid, integer) to authenticated;
