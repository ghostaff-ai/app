-- Words written about an OK card quote the message its action is in (card-screen.md, PR 3).
-- The app sent the action's label where post_message takes a message id, so writing about an
-- action failed with «invalid input syntax for type uuid» (2026-12-21).
--
-- - my_pending_actions also gives the action's message, for the app to quote.
-- - quote_part: an agent's message that is only its action card has no text of its own, so the
--   quote shows the action's label instead of nothing.

drop function public.my_pending_actions(uuid);

/**
 * As 20261126630000_action_cards.sql's, with the message the action's card is in (`message_id`,
 * last, so a build that doesn't know it reads the rest as before).
 */
create function public.my_pending_actions(target_org uuid)
returns table (
  id uuid,
  thread_id uuid,
  agent_id uuid,
  agent_name text,
  agent_ghost text,
  label text,
  preview text,
  created_at timestamptz,
  message_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.thread_id, a.agent_id, ag.name, ag.ghost, a.label,
         coalesce((
           select p->>'preview' from jsonb_array_elements(m.parts) p
           where p->>'type' = 'action' and p->>'actionId' = a.id::text
           limit 1
         ), ''),
         a.created_at,
         a.message_id
  from public.agent_actions a
  join public.messages m on m.id = a.message_id
  left join public.agents ag on ag.id = a.agent_id
  where a.org_id = target_org
    and public.is_member(target_org)
    and a.status = 'pending'
    and m.state <> 'working'
    and (case when a.decider = 'requester' then a.requested_by = auth.uid() else public.is_owner(target_org) end)
    and public.thread_level(a.thread_id) <> 'none'
  order by a.created_at desc
  limit 100;
$$;

revoke execute on function public.my_pending_actions(uuid) from public, anon;
grant execute on function public.my_pending_actions(uuid) to authenticated;

/** As 20261128930000_chat_actions.sql's; a message with no text is quoted by its action's label. */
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
    'text', left(coalesce(
      nullif((select string_agg(p->>'text', ' ') from jsonb_array_elements(m.parts) p where p->>'type' = 'text'), ''),
      (select p->>'label' from jsonb_array_elements(m.parts) p where p->>'type' = 'action' limit 1),
      ''), 300)
  )
  from public.messages m
  where m.id = target_message and m.thread_id = target_thread and m.deleted_at is null;
$$;
