-- An agent's answer in General is a line or two; the rest is in its own chat (docs/plans/ongoing/general-chat.md,
-- decision 8, Álvaro 2026-12-22). A mention is passed on to the agent's chat as its author's message, the agent answers
-- there with everything it has there (its cards, its decisions, its deep runs, its pushes), and General holds one short
-- message per mention, which the database keeps up to date from whatever answer the agent finishes.
--
-- - messages.short_of: on General's short message, the message passed on to the agent's chat.
-- - messages.short_answer: ... and the agent's answer it was made from last, where a tap goes.
-- - messages.short: on an agent's answer, the short version it wrote itself, `<corto>…</corto>`, taken out of its words.
-- - agent_runs.asked_message: the person's message a run was launched from, so its report answers that one, not
--   whatever they wrote last.

alter table public.messages
  add column short_of uuid references public.messages (id) on delete cascade,
  add column short_answer uuid references public.messages (id) on delete set null,
  add column short text;

create index messages_short_of on public.messages (short_of) where short_of is not null;
create index messages_short_answer on public.messages (short_answer) where short_answer is not null;
-- A mention is passed on to each agent once, however many requests ask for its answer.
create unique index messages_one_short_per_mention on public.messages (reply_to, author_agent) where short_of is not null;

-- A short message is written by nobody in General: several may wait at once, and none holds the chat.
drop index public.messages_one_working_per_thread;
create unique index messages_one_working_per_thread on public.messages (thread_id) where state = 'working' and short_of is null;

alter table public.agent_runs add column asked_message uuid references public.messages (id) on delete set null;

-- The short version -------------------------------------------------------------------------

/** A text as General shows it: its first paragraph without Markdown, of 200 characters at most, cut between words. */
create function public.short_text(body text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  line text;
begin
  -- The first paragraph with words in it once the marks are gone.
  select x.clean into line
  from (
    select p.i, trim(regexp_replace(
      regexp_replace(
        regexp_replace(p.par, '!?\[([^\]]*)\]\([^)]*\)', '\1', 'g'),
        '(^|\n)\s*(#{1,6}|>|[-*+])\s+', '\1', 'g'),
      '\*\*|__|`', '', 'g')) as clean
    from regexp_split_to_table(coalesce(body, ''), '\n\s*\n') with ordinality as p(par, i)
  ) x
  where x.clean <> ''
  order by x.i
  limit 1;
  line := regexp_replace(coalesce(line, ''), '\s+', ' ', 'g');
  if length(line) <= 200 then
    return line;
  end if;
  line := left(line, 199);
  return regexp_replace(case when line ~ '\s' then regexp_replace(line, '\s+\S*$', '') else line end, '[\s,;:.]+$', '') || '…';
end;
$$;
revoke execute on function public.short_text(text) from public, anon, authenticated;
grant execute on function public.short_text(text) to service_role;

/** The short version an agent wrote of its answer leaves its words and is kept beside them, in every chat. */
create function public.messages_take_short()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  said text;
begin
  if not exists (select 1 from jsonb_array_elements(new.parts) p where p->>'type' = 'text' and p->>'text' ~* '<corto>') then
    return new;
  end if;
  select trim((regexp_match(p->>'text', '<corto>([^<]*)</corto>', 'i'))[1]) into said
  from jsonb_array_elements(new.parts) with ordinality as x(p, i)
  where p->>'type' = 'text' and p->>'text' ~* '<corto>[^<]*</corto>'
  order by i desc
  limit 1;
  new.short := coalesce(nullif(said, ''), new.short);
  new.parts := (
    select coalesce(jsonb_agg(
      case when p->>'type' = 'text' and p->>'text' ~* '<corto>'
        then jsonb_set(p, '{text}', to_jsonb(regexp_replace(
          regexp_replace(p->>'text', '[`*]*<corto>[^<]*(</corto>)?[`*]*', '', 'gi'), '^\s+|\s+$', '', 'g')))
        else p
      end order by i), '[]'::jsonb)
    from jsonb_array_elements(new.parts) with ordinality as x(p, i)
  );
  return new;
end;
$$;

create trigger messages_take_short
  before insert or update of parts, state on public.messages
  for each row
  when (new.author_kind = 'agent')
  execute function public.messages_take_short();

/**
 * An agent finished an answer in its chat to a message passed on from General: General's short message says it. Also
 * one still waiting there, passed on by the same person before the message this answers: one reply answers both.
 */
create function public.messages_tell_general()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  said text;
begin
  said := public.short_text(coalesce(
    new.short,
    (select string_agg(p->>'text', E'\n\n' order by i) from jsonb_array_elements(new.parts) with ordinality as x(p, i) where p->>'type' = 'text')));
  if said = '' then
    said := case when new.stopped_at is not null then 'Se detuvo la respuesta.' else 'Te ha contestado en su chat.' end;
  end if;
  update public.messages g
  set parts = jsonb_build_array(jsonb_build_object('type', 'text', 'text', said)),
      state = new.state,
      ping = case when exists (select 1 from jsonb_array_elements(new.parts) p where p->>'type' = 'decision') then 'te_necesita' else new.ping end,
      short_answer = new.id,
      finished_at = coalesce(new.finished_at, clock_timestamp())
  from public.messages passed, public.messages answered
  where answered.id = new.reply_to
    and passed.id = g.short_of
    and passed.thread_id = new.thread_id
    and g.author_agent = new.author_agent
    and (passed.id = answered.id
         or (g.state = 'working' and passed.author_user = answered.author_user and passed.created_at <= answered.created_at));
  return null;
end;
$$;
revoke execute on function public.messages_tell_general() from public, anon, authenticated;

create trigger messages_tell_general
  after insert or update of parts, state on public.messages
  for each row
  when (new.author_kind = 'agent' and new.state <> 'working' and new.reply_to is not null and new.short_of is null)
  execute function public.messages_tell_general();

-- As 20261213400000_chat_import.sql's: a short message is no news of its own, the answer in the agent's chat is.
drop trigger messages_notify on public.messages;
create trigger messages_notify
  after insert or update of state on public.messages
  for each row
  when (new.stopped_at is null and new.import_key is null and new.short_of is null)
  execute function public.messages_notify();

-- Passing a mention on ---------------------------------------------------------------------

/**
 * Passes a person's message in General on to the agent they mentioned: a message of theirs in the agent's chat with
 * `passed` (what they said, what was being said, the files), and General's short message waiting for the answer, both
 * or neither. The passed message's id, or null when it was already passed on to that agent.
 */
create function public.pass_to_agent(asked uuid, target_agent uuid, passed jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  src public.messages;
  a public.agents;
  chat uuid;
  msg public.messages;
begin
  select m.* into src
  from public.messages m
  join public.threads t on t.id = m.thread_id and t.kind = 'general'
  where m.id = asked and m.author_kind = 'person' and m.author_user is not null and m.deleted_at is null;
  if not found then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  select * into a from public.agents x where x.id = target_agent and x.org_id = src.org_id;
  if not found or public.agent_level_for(a.id, src.author_user) <> 'talk' then
    raise exception 'they may not talk to this agent' using errcode = '42501';
  end if;
  if jsonb_typeof(passed) is distinct from 'array' or jsonb_array_length(passed) = 0 then
    raise exception 'what is passed on is required' using errcode = '22023';
  end if;
  -- Two requests for the same mention wait for each other here.
  perform 1 from public.messages m where m.id = src.id for update;
  if exists (select 1 from public.messages g where g.reply_to = src.id and g.author_agent = a.id and g.short_of is not null) then
    return null;
  end if;
  chat := public.agent_chat(a.id);
  insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, passed_on, parts)
  values (chat, src.org_id, 'person', src.author_user, src.author_name, true, passed)
  returning * into msg;
  insert into public.messages (thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to, short_of)
  values (src.thread_id, src.org_id, 'agent', a.id, a.name, '[]', 'working', src.id, msg.id);
  update public.threads set last_message_at = msg.created_at where id in (chat, src.thread_id);
  return msg.id;
end;
$$;
revoke execute on function public.pass_to_agent(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.pass_to_agent(uuid, uuid, jsonb) to service_role;

/**
 * As post_in_thread_answering, for a run that knows the message it was launched from: it answers that one, and the
 * asker's latest only when that one is gone.
 */
create function public.post_in_thread_replying(target_thread uuid, target_agent uuid, body text, asker uuid, asked uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  t public.threads;
  msg public.messages;
begin
  select * into a from public.agents x where x.id = target_agent;
  select * into t from public.threads x where x.id = target_thread;
  if a.id is null or t.id is null or a.org_id <> t.org_id then
    raise exception 'agent or chat not found' using errcode = 'P0002';
  end if;
  if nullif(trim(body), '') is null then
    raise exception 'a message is required' using errcode = '22023';
  end if;
  insert into public.messages (thread_id, org_id, author_kind, author_agent, author_name, parts, state, finished_at, reply_to)
  values (t.id, t.org_id, 'agent', a.id, a.name, jsonb_build_array(jsonb_build_object('type', 'text', 'text', body)), 'done', clock_timestamp(),
          coalesce(
            (select q.id from public.messages q where q.id = asked and q.thread_id = t.id and q.author_kind = 'person'),
            (select q.id from public.messages q
             where q.thread_id = t.id and q.author_kind = 'person' and q.author_user = asker
             order by q.created_at desc limit 1)))
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = t.id;
  return msg.id;
end;
$$;
revoke execute on function public.post_in_thread_replying(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.post_in_thread_replying(uuid, uuid, text, uuid, uuid) to service_role;
