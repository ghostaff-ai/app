-- Stop an agent mid-answer (chat-like-whatsapp.md, «Detener la respuesta», Álvaro 2026-12-12):
-- while an agent's reply is being written, the composer's round button stops it, as in the
-- ChatGPT and Claude apps. The reply keeps what it had written, ends at once and says so
-- quietly, and the chat is free for the next message.
--
-- A column, not a new state. The reply ends «done» with `stopped_at` set: every reader that
-- takes a «done» reply as an answer (the next turn's context, the queue, the filing note) keeps
-- doing so, and an app built before this shows the words it kept as any finished reply. A new
-- value of `state` would have reached every function and trigger that lists the states.
--
-- The database ends the reply itself, so stopping works whichever engine instance writes it,
-- or none (a paused reply, an instance that died). The engine writing it notices on its next
-- look (chat.ts, STOP_CHECK_MS), stops the model and writes nothing more into it: its writes
-- skip a stopped message (chatStore.ts).

alter table public.messages add column stopped_at timestamptz;

/**
 * Stops the agent's reply `target_message` while it is being written: anyone who may write in
 * its chat may (`thread_level`: «Hablar» on the agent, a member in General, an owner in a
 * draft's). Returns the message as it is now; one that already ended is returned unchanged.
 * A proposal still waiting in it is rejected: its card would never be seen.
 *
 * A reply a run writes is not stopped here (an agent on our runner, which launched with a nonce;
 * an Órdago job, started for a person): the run would go on spending with nowhere to write. A
 * routine answered as a chat turn also keeps a run row on its message (routines.ts, answerInChat:
 * origin `routine`, no nonce), but the engine's chat writes it, so it stops like any reply.
 */
create function public.stop_reply(target_message uuid)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.messages;
begin
  select * into m from public.messages x where x.id = target_message;
  if not found then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  if public.thread_level(m.thread_id) <> 'talk' then
    raise exception 'you may not write in this thread' using errcode = '42501';
  end if;
  if m.author_kind <> 'agent' then
    raise exception 'only an agent''s reply can be stopped' using errcode = '22023';
  end if;
  if m.state <> 'working' then
    return m;
  end if;
  if exists (
    select 1 from public.agent_runs r
    where r.message_id = m.id and r.state = 'running' and (r.nonce_hash is not null or r.origin <> 'routine')
  ) then
    raise exception 'a run is writing this reply' using errcode = '55000';
  end if;
  update public.messages x
  set state = 'done', stopped_at = now(), finished_at = now(), retry_at = null
  where x.id = m.id and x.state = 'working'
  returning * into m;
  if not found then
    -- It ended between the read and the write: as it is now.
    select * into m from public.messages x where x.id = target_message;
    return m;
  end if;
  update public.agent_actions a
  set status = 'rejected', result = 'La respuesta se detuvo antes de enseñar esta propuesta.', decided_at = now()
  where a.message_id = m.id and a.status = 'pending';
  return m;
end;
$$;

revoke execute on function public.stop_reply(uuid) from public, anon;
grant execute on function public.stop_reply(uuid) to authenticated;

-- A reply someone stopped is no news: nobody is told it «te ha contestado».
drop trigger messages_notify on public.messages;
create trigger messages_notify
  after insert or update of state on public.messages
  for each row
  when (new.stopped_at is null)
  execute function public.messages_notify();

/**
 * A stopped reply takes no new proposal: one the engine had in hand when the person stopped it would
 * wait for an approval on a card nobody sees. The engine also checks before proposing (chat.ts).
 */
create function public.agent_actions_not_on_stopped()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.messages m where m.id = new.message_id and m.stopped_at is not null) then
    raise exception 'that reply was stopped' using errcode = '55000';
  end if;
  return new;
end;
$$;

revoke execute on function public.agent_actions_not_on_stopped() from public, anon, authenticated;

create trigger agent_actions_not_on_stopped
  before insert on public.agent_actions
  for each row execute function public.agent_actions_not_on_stopped();
