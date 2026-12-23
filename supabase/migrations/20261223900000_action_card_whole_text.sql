-- An approval opened as a card shows all it would do (Álvaro, 2026-12-23), not only what its card in the chat fits.

-- All of it as readable text, when the card's `preview` was cut (apps/engine/src/actions.ts previewOf). Kept here and not
-- in the message, which goes again to every phone while the reply is written.
alter table public.agent_actions add column whole_text text;

/** As 20261126630000_action_cards.sql's, with the whole text. */
create or replace function public.my_pending_actions(target_org uuid)
returns table (
  id uuid,
  thread_id uuid,
  agent_id uuid,
  agent_name text,
  agent_ghost text,
  label text,
  preview text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.thread_id, a.agent_id, ag.name, ag.ghost, a.label,
         coalesce(a.whole_text, (
           select p->>'preview' from jsonb_array_elements(m.parts) p
           where p->>'type' = 'action' and p->>'actionId' = a.id::text
           limit 1
         ), ''),
         a.created_at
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
