-- «Pregúntale» on a photo proposal (docs/plans/ongoing/card-screen.md, PR 2): a
-- member who may talk to the agent writes to it, in its chat, with the block it
-- proposes for its photo quoted above their words, as ask_about_decision does
-- for a decision. Only about the proposal the agent has now: the title is the one
-- the person saw, and a proposal answered or replaced meanwhile is not found.

create or replace function public.ask_about_proposal(target_agent uuid, title text, body text)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  chat uuid;
  me text;
  clean text := trim(body);
  msg public.messages;
begin
  select * into a from public.agents x where x.id = target_agent;
  if not found or not public.is_member(a.org_id) then
    raise exception 'agent not found' using errcode = 'P0002';
  end if;
  if public.agent_level(a.id) <> 'talk' then
    raise exception 'you may not talk to this agent' using errcode = '42501';
  end if;
  if not exists (select 1 from public.agent_photos p where p.agent_id = a.id and p.proposal->>'title' = title) then
    raise exception 'proposal not found' using errcode = 'P0002';
  end if;
  if nullif(clean, '') is null or length(clean) > 8000 then
    raise exception 'a message of up to 8000 characters is required' using errcode = '22023';
  end if;

  chat := public.agent_chat(a.id);
  select m.display_name into me from public.memberships m where m.org_id = a.org_id and m.user_id = auth.uid();

  insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, parts)
  values (chat, a.org_id, 'person', auth.uid(), me, jsonb_build_array(
    jsonb_build_object('type', 'proposal_quote', 'agentId', a.id, 'title', title),
    jsonb_build_object('type', 'text', 'text', clean)))
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = chat;
  return msg;
end;
$$;

revoke execute on function public.ask_about_proposal(uuid, text, text) from public, anon;
grant execute on function public.ask_about_proposal(uuid, text, text) to authenticated;
