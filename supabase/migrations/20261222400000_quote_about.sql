-- A reply shows what it answers when that is not only words: a photo, a PDF, an audio, a decision.
-- quote_part gains `about`, a small snapshot of the main thing the quoted message carries, beside the
-- words it already had. Apps from before ignore it.

/**
 * What a message carries besides its words, small: the type of its most telling part, what a person
 * knows it by, and for a file where its thumbnail is. Null when it is only words. The app writes the
 * same for a message being sent (quoteAbout in packages/shared/src/chat.ts).
 */
create function public.quote_about(parts jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'type', p->>'type',
    'name', left(coalesce(p->>'label', p->>'name', p->>'title', p->>'question', p->>'app', p->>'benefit', p->>'motivo', p->'blocks'->0->>'title'), 200),
    'path', case when p->>'type' = 'document' then p->'path' end,
    'mediaType', case when p->>'type' = 'document' then p->'mediaType' end,
    'durationMs', p->'durationMs',
    'count', case when p->>'type' = 'document' then
      (select nullif(count(*), 1) from jsonb_array_elements(parts) d where d->>'type' = 'document') end
  ))
  from jsonb_array_elements(parts) with ordinality as x(p, n)
  cross join lateral (select array_position(
    array['document', 'voice', 'audio', 'decision', 'action', 'blocks', 'guide', 'account_ask', 'key_ask', 'way_in', 'navegador'],
    p->>'type') as rank) r
  where r.rank is not null
  order by r.rank, n
  limit 1;
$$;

revoke execute on function public.quote_about(jsonb) from public, anon, authenticated;
grant execute on function public.quote_about(jsonb) to service_role;

/** As 20261128930000_chat_actions.sql's, with what the message carries besides its words. */
create or replace function public.quote_part(target_message uuid, target_thread uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'type', 'quote',
    'messageId', m.id,
    'authorName', m.author_name,
    'kind', case when exists (select 1 from jsonb_array_elements(m.parts) p where p->>'type' = 'voice') then 'voice' else 'text' end,
    'text', left(coalesce((select string_agg(p->>'text', ' ') from jsonb_array_elements(m.parts) p where p->>'type' = 'text'), ''), 300)
  ) || coalesce((select jsonb_build_object('about', a) from public.quote_about(m.parts) a where a is not null), '{}'::jsonb)
  from public.messages m
  where m.id = target_message and m.thread_id = target_thread and m.deleted_at is null;
$$;

-- The replies already written, whose quote of a file is blank today: only `about` is added.
update public.messages m
set parts = (
  select jsonb_agg(
    case when p->>'type' in ('quote', 'forward') and public.quote_about(q.parts) is not null
      then p || jsonb_build_object('about', public.quote_about(q.parts)) else p end
    order by n)
  from jsonb_array_elements(m.parts) with ordinality as x(p, n)
  left join public.messages q on q.id::text = p->>'messageId' and q.org_id = m.org_id and q.deleted_at is null
)
where m.author_kind = 'person'
  and exists (
    select 1 from jsonb_array_elements(m.parts) p
    join public.messages q on q.id::text = p->>'messageId' and q.org_id = m.org_id and q.deleted_at is null
    where p->>'type' in ('quote', 'forward') and public.quote_about(q.parts) is not null
  );
