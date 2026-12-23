-- What a person writes is stored once, however many times their phone sends it (docs/plans/ideas/feels-instant.md):
-- the app keeps each message until it is stored and tries again, so an answer that got lost must not leave two.
--
-- One function for everything the app writes as a person, beside the ones the installed apps call (post_message,
-- chat_with, ask_about_decision, ask_about_proposal), which stay as they are until no supported build calls them.

/**
 * Writes `body` as whoever is signed in, with the id their app gave it: the same id again returns the message already
 * stored. In a chat (`target_thread`) or to an agent (`target_agent`), whose chat it opens if nobody has written yet.
 *
 * - `sender`: who wrote it, by the app's account. The database refuses it (28000) when somebody else is signed in by
 *   the time it arrives: a phone's queue never speaks as the next person.
 * - `quoted`: the message of that chat it replies to. One deleted while this waited to go is left out, as with a voice
 *   note or a file (quotePart in the engine): the person's words matter more than what they answered.
 * - `about_decision`, `about_proposal`, `about_action`: the card it was written on, quoted above the words. An action's
 *   card is in a message, which is what is quoted.
 */
create function public.send_message(
  message_id uuid,
  body text,
  target_thread uuid default null,
  target_agent uuid default null,
  sender uuid default null,
  quoted uuid default null,
  about_decision uuid default null,
  about_proposal text default null,
  about_action uuid default null
)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  t public.threads;
  chat uuid := target_thread;
  clean text := trim(body);
  quote jsonb;
  quoted_message uuid := quoted;
  msg public.messages;
begin
  if me is null or (sender is not null and sender <> me) then
    raise exception 'signed in as someone else' using errcode = '28000';
  end if;
  if message_id is null or num_nonnulls(target_thread, target_agent) <> 1 or num_nonnulls(quoted, about_decision, about_proposal, about_action) > 1 then
    raise exception 'an id, one chat and at most one thing quoted' using errcode = '22023';
  end if;
  -- Before the rights: it was stored when they had them, and this is only its answer, late.
  select * into msg from public.messages m where m.id = message_id;
  if found then
    if msg.author_user is distinct from me then
      raise exception 'that id is another message' using errcode = '23505';
    end if;
    return msg;
  end if;
  if nullif(clean, '') is null or length(clean) > 8000 then
    raise exception 'a message of up to 8000 characters is required' using errcode = '22023';
  end if;

  if target_agent is not null then
    if public.agent_level(target_agent) is distinct from 'talk' then
      raise exception 'you may not talk to this agent' using errcode = '42501';
    end if;
    chat := public.agent_chat(target_agent);
  elsif public.thread_level(target_thread) is distinct from 'talk' then
    raise exception 'you may not write in this thread' using errcode = '42501';
  end if;
  select * into t from public.threads x where x.id = chat;

  if about_decision is not null then
    select jsonb_build_object('type', 'decision_quote', 'decisionId', d.id, 'question', d.question) into quote
    from public.decisions d where d.id = about_decision and d.org_id = t.org_id and public.sees_decision(d, me);
    if quote is null then
      raise exception 'decision not found' using errcode = 'P0002';
    end if;
  elsif about_proposal is not null then
    select jsonb_build_object('type', 'proposal_quote', 'agentId', p.agent_id, 'title', about_proposal) into quote
    from public.agent_photos p where p.agent_id = target_agent and p.proposal->>'title' = about_proposal;
    if quote is null then
      raise exception 'proposal not found' using errcode = 'P0002';
    end if;
  elsif about_action is not null then
    select a.message_id into quoted_message from public.agent_actions a where a.id = about_action and a.thread_id = chat;
  end if;
  if quoted_message is not null then
    quote := public.quote_part(quoted_message, chat);
  end if;

  insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, passed_on, parts)
  values (
    message_id, chat, t.org_id, 'person', me,
    (select m.display_name from public.memberships m where m.org_id = t.org_id and m.user_id = me),
    false,
    case when quote is null then '[]'::jsonb else jsonb_build_array(quote) end
      || jsonb_build_array(jsonb_build_object('type', 'text', 'text', clean)))
  on conflict (id) do nothing
  returning * into msg;
  if not found then
    -- Two tries at once, and the other one got here first.
    select * into msg from public.messages m where m.id = message_id and m.author_user = me;
    if not found then
      raise exception 'that id is another message' using errcode = '23505';
    end if;
    return msg;
  end if;
  update public.threads set last_message_at = msg.created_at where id = chat;
  return msg;
end;
$$;

revoke execute on function public.send_message(uuid, text, uuid, uuid, uuid, uuid, uuid, text, uuid) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, uuid, uuid, uuid, uuid, text, uuid) to authenticated;
