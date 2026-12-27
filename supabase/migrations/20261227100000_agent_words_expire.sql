-- What an agent said and was told is kept 90 days, for the agents the engine names (WORDS_EXPIRE_AGENTS, scripts/env.sh;
-- apps/engine/src/wordsExpire.ts; Álvaro, 2026-12-27). An outside event (20261215100000_outside_events.sql) brings a
-- stranger's words: Órdago's Comunidad reads what players write, and Órdago promises them 90 days.
--
-- The whole chat goes, not only what an event's run said: people's replies quote those words, and the agent's answers to
-- them repeat them. With it, every copy the database makes of a message by itself: the chat's summary, a quote or a
-- forward in another chat, a report of the message, and the agent's runs' own texts (a run started by an event keeps the
-- event's words in its `brief`).

-- An agent's messages wherever it wrote them, by age: `messages_thread_time` finds only those of its own chat.
create index messages_agent_time on public.messages (author_agent, created_at) where author_agent is not null;

/**
 * Deletes the messages from before `before` in the chats of `target_agents` and those they wrote elsewhere, at most
 * `max_rows` and the oldest first, with the copies made of them, and empties the texts of as many of their runs. A run
 * stays, with when it was and how it ended. How many of each, and how many of the agents exist. The engine's alone.
 */
create function public.expire_agent_words(target_agents uuid[], before timestamptz, max_rows integer default 500)
returns table (agents integer, messages integer, quotes integer, runs integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch integer := least(greatest(max_rows, 1), 1000);
  gone uuid[];
begin
  select count(*) into agents from public.agents a where a.id = any (target_agents);

  select coalesce(array_agg(d.id), '{}') into gone
  from (
    select m.id
    from public.messages m
    where m.id in (
      select x.id from public.threads t join public.messages x on x.thread_id = t.id
      where t.agent_id = any (target_agents) and x.created_at < before
      union
      select x.id from public.messages x where x.author_agent = any (target_agents) and x.created_at < before
    )
    order by m.created_at
    limit batch
  ) d;
  -- Their short answers in General go with them (messages.short_of cascades): named here so that quotes of those go too.
  gone := gone || array(select g.id from public.messages g where g.short_of = any (gone) and g.id <> all (gone));

  quotes := 0;
  messages := 0;
  if cardinality(gone) > 0 then
    -- A quote carries the first words of the message, and its file's name; the reply is somebody's own and stays.
    update public.messages m
    set parts = (
      select jsonb_agg(case when p->>'type' in ('quote', 'forward') and p->>'messageId' = any (gone::text[])
                            then (p - 'about') || '{"text": ""}'::jsonb else p end order by n)
      from jsonb_array_elements(m.parts) with ordinality as x(p, n)
    )
    where m.org_id in (select a.org_id from public.agents a where a.id = any (target_agents))
      and m.id <> all (gone)
      and exists (select 1 from jsonb_array_elements(m.parts) p
                  where p->>'type' in ('quote', 'forward') and p->>'messageId' = any (gone::text[]));
    get diagnostics quotes = row_count;

    update public.message_reports r set said = '' where r.message_id = any (gone);
    -- A summary folds in the one before it, so it would carry the oldest words for ever: the next reply writes another
    -- from the messages that are left.
    delete from public.conversation_summaries s
    using public.threads t
    where t.id = s.thread_id and t.agent_id = any (target_agents)
      and exists (select 1 from public.messages m where m.thread_id = t.id and m.id = any (gone));
    delete from public.messages m where m.id = any (gone);
    get diagnostics messages = row_count;
  end if;

  update public.agent_runs r set brief = null, summary = null, headline = null, outbox = '[]'::jsonb
  where r.id in (
    select x.id from public.agent_runs x
    where x.agent_id = any (target_agents) and x.started_at < before and x.state <> 'running'
      and (x.brief is not null or x.summary is not null or x.headline is not null or x.outbox <> '[]'::jsonb)
    order by x.started_at
    limit batch
  );
  get diagnostics runs = row_count;
  return next;
end;
$$;

/**
 * The files stored before `before` in the chats of `target_agents`, oldest first: what the tick deletes through the
 * Storage API (deleting the rows here would leave the files). Chat files are at <org>/<thread>/… The engine's alone.
 */
create function public.expired_agent_files(target_agents uuid[], before timestamptz, max_rows integer default 200)
returns table (bucket text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name
  from public.threads t
  -- «0» is the character after «/»: every name under the chat's folder, by the index on names.
  join storage.objects o
    on o.name collate "C" >= t.org_id || '/' || t.id || '/' and o.name collate "C" < t.org_id || '/' || t.id || '0'
  where t.agent_id = any (target_agents)
    and o.bucket_id in ('documents', 'voice-notes')
    and o.created_at < before
  order by o.created_at
  limit least(greatest(max_rows, 1), 1000);
$$;

revoke execute on function public.expire_agent_words(uuid[], timestamptz, integer) from public, anon, authenticated;
revoke execute on function public.expired_agent_files(uuid[], timestamptz, integer) from public, anon, authenticated;
grant execute on function public.expire_agent_words(uuid[], timestamptz, integer) to service_role;
grant execute on function public.expired_agent_files(uuid[], timestamptz, integer) to service_role;
