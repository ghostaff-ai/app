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
 * A reply a run writes (an agent on a runner, a routine's run) is not stopped here: the run
 * would go on spending without anywhere to write.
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
  if exists (select 1 from public.agent_runs r where r.message_id = m.id and r.state = 'running') then
    raise exception 'a run is writing this reply' using errcode = '55000';
  end if;
  update public.messages x
  set state = 'done', stopped_at = now(), finished_at = now(), retry_at = null
  where x.id = m.id and x.state = 'working'
  returning * into m;
  if not found then
    -- It ended between the read and the write: as it is now.
    select * into m from public.messages x where x.id = target_message;
  end if;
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
