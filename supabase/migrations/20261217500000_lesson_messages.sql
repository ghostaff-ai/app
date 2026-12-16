-- A correction a person writes in an agent's own chat may become a lesson too
-- (docs/plans/ongoing/learning-from-finished-work.md, slice 2, Álvaro 2026-12-16). It joins the answers' queue
-- (20261217300000_lesson_reviews.sql): the same table, caps and rest.
--
-- - messages.passed_on: whether what a message says was passed on (shared from the phone, sent through WhatsApp or
--   Instagram, forwarded) rather than written to the agent here. Only an explicit `false` makes it a person's own
--   words: what was stored before this column, or by a path that doesn't say, is null, and is never evidence.
-- - lesson_messages_to_check, queue_lesson_messages: the engine reads the messages that come after a reply, decides
--   with its list of phrases (lessons.ts) which correct something, and each is settled once, ever.
-- - claim_lesson_reviews also gives those messages, and up to five of the person's own before each, that day.

alter table public.messages add column passed_on boolean;

-- What lesson_messages_to_check looks for on every tick.
create index messages_own_words on public.messages (created_at) where passed_on is false and author_kind = 'person';

-- Every path that writes as a person ------------------------------------------------------
-- The engine's own (files.ts, voiceNotes.ts) say it in their insert. An imported message (put_imported_message) stays null.

/** As 20261128930000_chat_actions.sql's: what is written in the box is the person's own. */
create or replace function public.post_message(target_thread uuid, body text, quoted uuid default null)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.threads;
  me text;
  clean text := trim(body);
  quote jsonb;
  msg public.messages;
begin
  select * into t from public.threads x where x.id = target_thread;
  if not found or public.thread_level(target_thread) <> 'talk' then
    raise exception 'you may not write in this thread' using errcode = '42501';
  end if;
  if nullif(clean, '') is null or length(clean) > 8000 then
    raise exception 'a message of up to 8000 characters is required' using errcode = '22023';
  end if;
  if quoted is not null then
    quote := public.quote_part(quoted, t.id);
    if quote is null then
      raise exception 'that message is not in this chat' using errcode = '22023';
    end if;
  end if;
  select m.display_name into me from public.memberships m where m.org_id = t.org_id and m.user_id = auth.uid();

  insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, passed_on, parts)
  values (t.id, t.org_id, 'person', auth.uid(), me, false,
          case when quote is null then '[]'::jsonb else jsonb_build_array(quote) end
          || jsonb_build_array(jsonb_build_object('type', 'text', 'text', clean)))
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = t.id;
  return msg;
end;
$$;

/** As 20261128930000_chat_actions.sql's: what is forwarded is somebody else's, or said about something else. */
create or replace function public.forward_to_agent(target_message uuid, target_agent uuid)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  src public.messages;
  a public.agents;
  t public.threads;
  chat uuid;
  me text;
  msg public.messages;
begin
  select * into src from public.messages x where x.id = target_message and x.deleted_at is null;
  if not found or public.thread_level(src.thread_id) = 'none' then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  select * into a from public.agents x where x.id = target_agent and x.org_id = src.org_id;
  if not found or public.agent_level(a.id) <> 'talk' then
    raise exception 'you may not talk to this agent' using errcode = '42501';
  end if;
  select * into t from public.threads x where x.id = src.thread_id;
  chat := public.agent_chat(a.id);
  select m.display_name into me from public.memberships m where m.org_id = a.org_id and m.user_id = auth.uid();
  insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, passed_on, parts)
  values (chat, a.org_id, 'person', auth.uid(), me, true, jsonb_build_array(
    public.quote_part(src.id, src.thread_id) || jsonb_build_object('type', 'forward', 'from', t.title, 'at', src.created_at)))
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = chat;
  return msg;
end;
$$;

/** As 20261128700000_group_chat_per_agent.sql's: the words under the quoted decision are the person's own. */
create or replace function public.ask_about_decision(target_decision uuid, body text)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  a public.agents;
  chat uuid;
  me text;
  clean text := trim(body);
  msg public.messages;
begin
  select * into d from public.decisions x where x.id = target_decision;
  if not found or not public.is_member(d.org_id) then
    raise exception 'decision not found' using errcode = 'P0002';
  end if;
  select * into a from public.agents x where x.id = d.agent_id and x.org_id = d.org_id;
  if not found then
    raise exception 'no agent to ask about this decision' using errcode = '22023';
  end if;
  if public.agent_level(a.id) <> 'talk' then
    raise exception 'you may not talk to this agent' using errcode = '42501';
  end if;
  if nullif(clean, '') is null or length(clean) > 8000 then
    raise exception 'a message of up to 8000 characters is required' using errcode = '22023';
  end if;

  chat := public.agent_chat(a.id);
  select m.display_name into me from public.memberships m where m.org_id = a.org_id and m.user_id = auth.uid();

  insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, passed_on, parts)
  values (chat, a.org_id, 'person', auth.uid(), me, false, jsonb_build_array(
    jsonb_build_object('type', 'decision_quote', 'decisionId', d.id, 'question', d.question),
    jsonb_build_object('type', 'text', 'text', clean)))
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = chat;
  return msg;
end;
$$;

/** As 20261203100000_ask_about_proposal.sql's: the words under the quoted proposal are the person's own. */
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

  insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, passed_on, parts)
  values (chat, a.org_id, 'person', auth.uid(), me, false, jsonb_build_array(
    jsonb_build_object('type', 'proposal_quote', 'agentId', a.id, 'title', title),
    jsonb_build_object('type', 'text', 'text', clean)))
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = chat;
  return msg;
end;
$$;

-- The queue --------------------------------------------------------------------------------

alter table public.lesson_reviews
  alter column answer_id drop not null,
  add column message_id uuid unique references public.messages (id) on delete cascade,
  add constraint lesson_reviews_one_source check (num_nonnulls(answer_id, message_id) = 1),
  drop constraint lesson_reviews_state_check,
  -- unmatched: a message that came after a reply and corrects nothing, by the engine's list; it is not looked at again.
  add constraint lesson_reviews_state_check check (state in ('waiting', 'reviewing', 'kept', 'nothing', 'full', 'noted', 'dropped', 'failed', 'unmatched'));

/**
 * A person's own words in a message to an agent, in that agent's own chat; null when they are not surely theirs and
 * for it. Not: what was passed on, or may have been; imported or deleted; a voice note with no transcript yet; one
 * that calls somebody else by @, or that another agent answered; an answer the agent wrote for a tap (quick_replies),
 * even with words after it. Never what it quotes or attaches.
 */
create function public.lesson_message_words(target_message uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(trim(w.words), '')
  from public.messages m
  join public.threads t on t.id = m.thread_id and t.kind = 'agent'
  join public.agents g on g.id = t.agent_id
  cross join lateral (
    select string_agg(x.part->>'text', E'\n' order by x.n) as words
    from jsonb_array_elements(m.parts) with ordinality as x(part, n)
    where x.part->>'type' = 'text'
  ) w
  where m.id = target_message
    and m.author_kind = 'person' and m.author_user is not null
    and m.passed_on is false and m.import_key is null and m.deleted_at is null
    -- A kind of part this doesn't know may be somebody else's.
    and not exists (
      select 1 from jsonb_array_elements(m.parts) p
      where coalesce(p->>'type', '') not in ('text', 'quote', 'decision_quote', 'proposal_quote', 'document', 'voice')
         or (p->>'type' = 'voice' and p->>'transcription' is distinct from 'done')
    )
    -- Its own name aside («@Ana» but not «@Anabel», as mentions_member reads it), whom it calls is somebody else.
    and regexp_replace(w.words, '(^|\s)@' || regexp_replace(g.name, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '(?![[:alnum:]_])', '\1', 'gi') !~ '(^|\s)@'
    and not exists (
      select 1 from public.messages r
      where r.thread_id = m.thread_id and r.created_at > m.created_at
        and r.reply_to = m.id and r.author_agent is distinct from t.agent_id
    )
    and not exists (
      select 1
      from (
        select q.parts from public.messages q
        where q.thread_id = m.thread_id and q.author_kind = 'agent' and q.created_at < m.created_at
        order by q.created_at desc
        limit 3
      ) asked
      cross join lateral jsonb_array_elements(asked.parts) p
      cross join lateral jsonb_array_elements_text(case when jsonb_typeof(p->'options') = 'array' then p->'options' else '[]'::jsonb end) as o(choice)
      where p->>'type' = 'quick_replies' and starts_with(trim(w.words), trim(o.choice))
    );
$$;

revoke execute on function public.lesson_message_words(uuid) from public, anon, authenticated;

/**
 * On the tick: the messages of the last three days that come after something the agent of the chat said and nobody
 * has settled yet, with the person's words and whether they had just stopped its reply. Not before 15 minutes, when
 * their author can no longer edit them (edit_message). The same agents as queue_lesson_reviews. `only_orgs`: ids or
 * slugs; null for every organisation.
 */
create function public.lesson_messages_to_check(only_orgs text[] default null)
returns table (message_id uuid, words text, stopped boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.words, c.stopped
  from (
    select m.id, m.created_at, public.lesson_message_words(m.id) as words, coalesce(reply.stopped_at < m.created_at, false) as stopped
    from public.messages m
    join public.threads t on t.id = m.thread_id and t.kind = 'agent'
    join public.agents g on g.id = t.agent_id
    join public.organizations o on o.id = t.org_id
    join public.memberships mine on mine.org_id = t.org_id and mine.user_id = m.author_user
    cross join lateral (
      select r.author_agent, r.stopped_at from public.messages r
      where r.thread_id = m.thread_id and r.author_kind = 'agent' and r.created_at < m.created_at
      order by r.created_at desc
      limit 1
    ) reply
    where m.passed_on is false and m.author_kind = 'person'
      and m.created_at >= now() - interval '3 days' and m.created_at <= now() - interval '15 minutes'
      and reply.author_agent = t.agent_id
      and (only_orgs is null or o.slug = any (only_orgs) or o.id::text = any (only_orgs))
      and g.runner <> 'ordago_job' and g.slug is not null
      and not exists (select 1 from public.lesson_reviews r where r.message_id = m.id)
      and exists (select 1 from public.agents_every_member_sees(t.org_id) v where v = g.id)
  ) c
  where c.words is not null
  order by c.created_at
  limit 500;
$$;

/** Settles messages the engine checked: `corrections` wait for their review, `others` are never looked at again. */
create function public.queue_lesson_messages(corrections uuid[], others uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.lesson_reviews (org_id, agent_id, person_id, message_id, state, finished_at)
  select t.org_id, t.agent_id, m.author_user, m.id,
         case when m.id = any (corrections) then 'waiting' else 'unmatched' end,
         case when m.id = any (corrections) then null else now() end
  from public.messages m
  join public.threads t on t.id = m.thread_id
  where m.id = any (coalesce(corrections, '{}') || coalesce(others, '{}'))
    and public.lesson_message_words(m.id) is not null
  on conflict (message_id) do nothing;
$$;

revoke execute on function public.lesson_messages_to_check(text[]) from public, anon, authenticated;
revoke execute on function public.queue_lesson_messages(uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.lesson_messages_to_check(text[]) to service_role;
grant execute on function public.queue_lesson_messages(uuid[], uuid[]) to service_role;

/**
 * As 20261217300000_lesson_reviews.sql's, and the agents with a message waiting too (queue_lesson_messages): one
 * deleted or over three days old is dropped, as an answer taken back is.
 */
create or replace function public.queue_lesson_reviews(only_orgs text[] default null)
returns table (org_id uuid, agent_id uuid, model text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.lesson_reviews r set state = 'dropped', finished_at = now()
  where (r.state = 'waiting' or (r.state = 'reviewing' and r.leased_until < now()))
    and (exists (select 1 from public.answers a
                 where a.id = r.answer_id and (a.answered_at < now() - interval '3 days' or a.undone_at is not null))
         or exists (select 1 from public.messages m
                    where m.id = r.message_id and (m.created_at < now() - interval '3 days' or m.deleted_at is not null)));

  insert into public.lesson_reviews (org_id, agent_id, person_id, answer_id)
  select a.org_id, a.agent_id, a.answered_by, a.id
  from public.answers a
  join public.agents g on g.id = a.agent_id and g.org_id = a.org_id
  join public.organizations o on o.id = a.org_id
  join public.memberships m on m.org_id = a.org_id and m.user_id = a.answered_by
  left join public.decisions d on d.id = a.decision_id
  where a.note is not null and trim(a.note) <> ''
    and a.answered_at >= now() - interval '3 days'
    and a.undone_at is null
    and (only_orgs is null or o.slug = any (only_orgs) or o.id::text = any (only_orgs))
    and g.runner <> 'ordago_job' and g.slug is not null
    and (a.source = 'tray' or (d.id is not null and d.kind <> 'regla' and not d.to_do))
    and not exists (select 1 from public.lesson_reviews r where r.answer_id = a.id)
    and exists (select 1 from public.agents_every_member_sees(a.org_id) v where v = a.agent_id)
  on conflict (answer_id) do nothing;

  return query
  select r.org_id, r.agent_id, g.model
  from public.lesson_reviews r
  left join public.answers a on a.id = r.answer_id
  left join public.messages m on m.id = r.message_id
  join public.agents g on g.id = r.agent_id
  join public.organizations o on o.id = r.org_id
  where (only_orgs is null or o.slug = any (only_orgs) or o.id::text = any (only_orgs))
    and ((r.state = 'waiting' and coalesce(a.answered_at, m.created_at) <= now() - interval '30 minutes')
         or (r.state = 'reviewing' and r.leased_until < now()))
  group by r.org_id, r.agent_id, g.model
  order by min(coalesce(a.answered_at, m.created_at));
end;
$$;

/**
 * As 20261217300000_lesson_reviews.sql's, over the answers and the messages of one person together. `source` is also
 * `chat`, a message that corrects the agent, and `chat_before`, one of up to five of the same person's before it in
 * that chat that day. Never the reply it corrects, nor what it quotes or attaches. `answer_id` is then the message's.
 * A person who wrote in the agent's chat less than 30 minutes ago is still at it.
 */
create or replace function public.claim_lesson_reviews(target_agent uuid)
returns table (
  review_id uuid, org_id uuid, agent_id uuid, agent_name text, agent_slug text, agent_model text,
  person_name text, tries integer,
  answer_id uuid, source text, kind text, tray text, said text, words text, answered_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.agents;
  taken uuid;
  who uuid;
  today date := (now() at time zone 'Europe/Madrid')::date;
begin
  select * into g from public.agents x where x.id = target_agent;
  if not found then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lesson_reviews:' || g.org_id::text, 0));

  if g.runner = 'ordago_job' or g.slug is null
     or not exists (select 1 from public.agents_every_member_sees(g.org_id) v where v = g.id)
     or exists (select 1 from public.messages m where m.author_agent = g.id and m.state = 'working')
     or exists (select 1 from public.agent_runs r where r.agent_id = g.id and r.state = 'running')
     or exists (select 1 from public.lesson_reviews r where r.agent_id = g.id and r.state = 'reviewing' and r.leased_until >= now()) then
    return;
  end if;

  select r.review_id into taken from public.lesson_reviews r
  where r.agent_id = g.id and r.state = 'reviewing'
  order by r.claimed_at limit 1;

  if taken is null then
    if exists (select 1 from public.lesson_reviews r where r.agent_id = g.id and r.rests_until > now())
       or (select count(distinct r.review_id) from public.lesson_reviews r
           where r.agent_id = g.id and r.state not in ('noted', 'dropped')
             and (r.claimed_at at time zone 'Europe/Madrid')::date = today) >= 3
       or (select count(distinct r.review_id) from public.lesson_reviews r
           where r.org_id = g.org_id and r.state not in ('noted', 'dropped')
             and (r.claimed_at at time zone 'Europe/Madrid')::date = today) >= 20 then
      return;
    end if;

    select r.person_id into who
    from public.lesson_reviews r
    left join public.answers a on a.id = r.answer_id and a.undone_at is null
    left join public.messages m on m.id = r.message_id and m.deleted_at is null
    join public.memberships mine on mine.org_id = r.org_id and mine.user_id = r.person_id
    where r.agent_id = g.id and r.state = 'waiting' and (a.id is not null or m.id is not null)
    group by r.person_id
    having greatest(
             max(coalesce(a.answered_at, m.created_at)),
             (select max(w.created_at) from public.messages w join public.threads t on t.id = w.thread_id
              where t.agent_id = g.id and t.kind = 'agent' and w.author_user = r.person_id and w.import_key is null)
           ) <= now() - interval '30 minutes'
        or min(coalesce(a.answered_at, m.created_at)) <= now() - interval '3 hours'
    order by min(coalesce(a.answered_at, m.created_at))
    limit 1;
    if who is null then
      return;
    end if;

    taken := gen_random_uuid();
    update public.lesson_reviews r set
      state = 'reviewing', review_id = taken, claimed_at = now(), leased_until = now()
    where r.agent_id = g.id and r.person_id = who and r.state = 'waiting'
      and (exists (select 1 from public.answers a
                   where a.id = r.answer_id and a.undone_at is null and a.answered_at <= now() - interval '30 minutes')
           or exists (select 1 from public.messages m
                      where m.id = r.message_id and m.deleted_at is null and m.created_at <= now() - interval '30 minutes'));
  end if;

  update public.lesson_reviews r set tries = r.tries + 1, leased_until = now() + interval '15 minutes'
  where r.review_id = taken;

  return query
  select taken, g.org_id, g.id, g.name, g.slug, g.model, e.person, e.tries, e.id, e.source, e.kind, e.tray, e.said, e.words, e.said_at
  from (
    select coalesce(a.answered_by_name, mine.display_name) as person, r.tries as tries, a.id as id, a.source as source, d.kind as kind, a.tray as tray,
           case
             when a.source = 'decision' then a.answer
             -- A tray's first action is the yes, by the file's format (as autonomy_streaks reads it).
             when t.id is not null then case when a.action = t.actions -> 0 ->> 'id' then 'ok' else 'no' end
           end as said,
           a.note as words, a.answered_at as said_at
    from public.lesson_reviews r
    join public.answers a on a.id = r.answer_id
    left join public.memberships mine on mine.org_id = r.org_id and mine.user_id = r.person_id
    left join public.decisions d on d.id = a.decision_id
    left join public.trays t on a.source = 'tray' and t.agent_id = r.agent_id and t.name = a.tray
    where r.review_id = taken
    union all
    -- With no words left when they stopped being evidence meanwhile: the engine drops the review.
    select coalesce(mine.display_name, nullif(m.author_name, '')), r.tries, m.id, 'chat', null, null, null,
           coalesce(public.lesson_message_words(m.id), ''), m.created_at
    from public.lesson_reviews r
    join public.messages m on m.id = r.message_id
    left join public.memberships mine on mine.org_id = r.org_id and mine.user_id = r.person_id
    where r.review_id = taken
    union all
    (
      select distinct on (c.id) coalesce(mine.display_name, nullif(c.author_name, '')), r.tries, c.id, 'chat_before', null, null, null, c.words, c.created_at
      from public.lesson_reviews r
      join public.messages m on m.id = r.message_id
      left join public.memberships mine on mine.org_id = r.org_id and mine.user_id = r.person_id
      cross join lateral (
        select x.id, x.author_name, x.created_at, public.lesson_message_words(x.id) as words
        from public.messages x
        where x.thread_id = m.thread_id and x.author_user = r.person_id and x.passed_on is false
          and x.created_at < m.created_at
          and x.created_at >= date_trunc('day', m.created_at at time zone 'Europe/Madrid') at time zone 'Europe/Madrid'
          -- What an earlier review read stays read: a lesson forgotten since does not come back through it.
          and x.created_at > coalesce((
            select max(seen.created_at)
            from public.lesson_reviews past join public.messages seen on seen.id = past.message_id
            where past.agent_id = r.agent_id and past.person_id = r.person_id
              and past.review_id <> taken and seen.created_at < m.created_at), '-infinity')
          and public.lesson_message_words(x.id) is not null
        order by x.created_at desc
        limit 5
      ) c
      where r.review_id = taken
        and not exists (select 1 from public.lesson_reviews also where also.review_id = taken and also.message_id = c.id)
      order by c.id
    )
  ) e
  order by e.said_at;
end;
$$;

/**
 * As 20261217300000_lesson_reviews.sql's, which failed on a review of more than one text: it read the agent back from
 * every row it closed, and only one fits.
 */
create or replace function public.finish_lesson_review(target_review uuid, outcome text, with_commit text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  whose uuid;
begin
  if outcome is null or outcome not in ('kept', 'nothing', 'full', 'noted', 'dropped', 'failed') then
    raise exception 'not how a review ends' using errcode = '22023';
  end if;
  select r.agent_id into whose from public.lesson_reviews r
  where r.review_id = target_review and r.state = 'reviewing'
  limit 1
  for update;
  if whose is null then
    return false;
  end if;
  update public.lesson_reviews r set state = outcome, commit_sha = with_commit, finished_at = now()
  where r.review_id = target_review and r.state = 'reviewing';

  if outcome = 'nothing' and (
    select count(*) = 5 and bool_and(latest.state = 'nothing')
    from (
      select min(r.state) as state
      from public.lesson_reviews r
      where r.agent_id = whose and r.state in ('kept', 'nothing', 'full')
        and r.finished_at > coalesce(
          (select max(x.finished_at) from public.lesson_reviews x where x.agent_id = whose and x.rests_until is not null), '-infinity')
      group by r.review_id
      order by max(r.finished_at) desc
      limit 5
    ) latest
  ) then
    update public.lesson_reviews r set rests_until = now() + interval '7 days' where r.review_id = target_review;
  end if;
  return true;
end;
$$;
