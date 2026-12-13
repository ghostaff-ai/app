-- When an agent pings a person (agent-pings.md, Álvaro 2026-12-13): each agent message carries a level the agent
-- picks, and only some levels push.
--
-- - messages.ping: `contesta` (it answers someone who asked: that person is told), `te_necesita` (a question, a
--   decision or something only a person can do: whoever follows the agent is told «Te necesita»), `informa`
--   (status, a report: nobody is told; it is counted in the daily summary), `aviso` (slice 3, named avisos).
--   The agent writes it as `<nivel>…</nivel>` in its text (engine ping.ts); messages_take_ping takes it out on
--   every write, whichever path wrote it, and gives a finished message without one its default: `contesta`
--   when a person asked (reply_to), `informa` when the clock, an event or the agent itself started it.
-- - push_outbox.send_after: a `te_necesita` queued between 23:00 and the person's summary hour waits for that hour
--   (push_hold_until); claim_pushes skips it until then and measures «an hour old» from it.
-- - Failures: «No ha podido acabar» reaches only a person who was waiting (messages_notify); a run nobody asked
--   for that fails three times in a row tells the owners once (agent_runs_fail_streak).
-- - A decision due within a day tells at once (queue_due_decisions, from the engine's tick), once.
-- - daily_push_candidates also counts the `informa` news a person has not read since their last summary.
--
-- Nothing an installed app reads changes shape: the app ignores `ping`, and the engine reads the summary's new
-- columns tolerantly.

-- The level ----------------------------------------------------------------------------------------------------

alter table public.messages add column ping text
  check (ping in ('contesta', 'te_necesita', 'informa', 'aviso'));

/** The level a text names in `<nivel>…</nivel>`, or null: «te necesita» and «te_necesita» alike. */
create function public.ping_named(said text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case regexp_replace(lower(trim((regexp_match(said, '<nivel>([^<]*)</nivel>', 'i'))[1])), '[\s_-]+', '_', 'g')
    when 'contesta' then 'contesta'
    when 'te_necesita' then 'te_necesita'
    when 'informa' then 'informa'
  end;
$$;

/**
 * Takes an agent's `<nivel>` out of its text, keeping what it named; a finished message without one gets its
 * default. An unclosed tag (a reply still being written) is taken out too, so it never shows in the chat.
 */
create function public.messages_take_ping()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  named text;
begin
  if new.author_kind <> 'agent' then
    return new;
  end if;
  if exists (select 1 from jsonb_array_elements(new.parts) p where p->>'type' = 'text' and p->>'text' ~* '<nivel>') then
    select public.ping_named(p->>'text') into named
    from jsonb_array_elements(new.parts) with ordinality as x(p, i)
    where p->>'type' = 'text' and public.ping_named(p->>'text') is not null
    order by i desc
    limit 1;
    new.ping := coalesce(named, new.ping);
    new.parts := (
      select coalesce(jsonb_agg(
        case when p->>'type' = 'text' and p->>'text' ~* '<nivel>'
          then jsonb_set(p, '{text}', to_jsonb(regexp_replace(
            regexp_replace(p->>'text', '[`*]*<nivel>[^<]*(</nivel>)?[`*]*', '', 'gi'), '^\s+|\s+$', '', 'g')))
          else p
        end order by i), '[]'::jsonb)
      from jsonb_array_elements(new.parts) with ordinality as x(p, i)
    );
  end if;
  if new.ping is null and new.state in ('done', 'failed') then
    new.ping := case
      when exists (select 1 from public.messages q where q.id = new.reply_to and q.author_kind = 'person') then 'contesta'
      else 'informa'
    end;
  end if;
  return new;
end;
$$;

create trigger messages_take_ping
  before insert or update of parts, state on public.messages
  for each row execute function public.messages_take_ping();

-- The night ----------------------------------------------------------------------------------------------------

alter table public.push_outbox add column send_after timestamptz;

/**
 * Until when a push that can wait is held for this person: their summary's hour, when `at` falls between 23:00
 * and that hour in their phone's time zone (Madrid for one the database doesn't know); null when it goes now.
 */
create function public.push_hold_until(person uuid, at timestamptz default now())
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  zone text;
  hour_of_summary integer;
  here timestamp;
  h integer;
  target timestamp;
begin
  select d.time_zone into zone from public.device_tokens d where d.user_id = person order by d.updated_at desc limit 1;
  hour_of_summary := coalesce((select p.daily_hour from public.push_preferences p where p.user_id = person), 9);
  if hour_of_summary >= 23 then
    return null;
  end if;
  begin
    here := at at time zone coalesce(zone, 'Europe/Madrid');
  exception when invalid_parameter_value then
    zone := 'Europe/Madrid';
    here := at at time zone zone;
  end;
  zone := coalesce(zone, 'Europe/Madrid');
  h := extract(hour from here)::integer;
  if h < 23 and h >= hour_of_summary then
    return null;
  end if;
  target := date_trunc('day', here) + make_interval(hours => hour_of_summary);
  if h >= 23 then
    target := target + interval '1 day';
  end if;
  return target at time zone zone;
end;
$$;

revoke execute on function public.push_hold_until(uuid, timestamptz) from public, anon, authenticated;

/** As 20261126400000_notifications.sql's, but a held push waits for its hour, and is an hour old from then. */
create or replace function public.claim_pushes(max_rows integer)
returns setof public.push_outbox
language plpgsql
security definer
set search_path = ''
as $$
begin
  if max_rows is null or max_rows < 1 then
    raise exception 'max_rows must be at least 1' using errcode = '22023';
  end if;

  update public.push_outbox o
  set outcome = 'stale', sent_at = now()
  where o.kind = 'reply' and o.sent_at is null
    and coalesce(o.send_after, o.created_at) < now() - interval '1 hour'
    and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes');

  update public.push_outbox o
  set outcome = 'read', sent_at = now()
  from public.messages m, public.thread_reads r
  where o.kind = 'reply' and o.sent_at is null
    and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes')
    and m.id = o.message_id
    and r.thread_id = o.thread_id and r.user_id = o.user_id
    and r.read_at >= coalesce(m.finished_at, m.created_at);

  return query
  update public.push_outbox o
  set claimed_at = now()
  where o.id in (
    select x.id from public.push_outbox x
    where x.sent_at is null
      and (x.send_after is null or x.send_after <= now())
      and (x.claimed_at is null or x.claimed_at < now() - interval '2 minutes')
    order by x.created_at
    limit max_rows
    for update skip locked
  )
  returning o.*;
end;
$$;

-- Who is told --------------------------------------------------------------------------------------------------

/**
 * As 20261212400000_agent_push_follow.sql's, by the message's level: `contesta` tells whoever asked and whoever it
 * @mentions; `te_necesita` tells them and whoever follows the agent, held at night; `informa` and `aviso` tell
 * nobody here. «No ha podido acabar» tells only whoever asked. A draft's conversation and General keep their rules.
 */
create or replace function public.messages_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.threads;
  asker uuid;
  route text;
begin
  select * into t from public.threads x where x.id = new.thread_id;

  if t.kind = 'general' then
    if new.author_kind = 'person' then
      if tg_op <> 'INSERT' then
        return null;
      end if;
      insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id)
      select m.user_id, t.org_id, 'reply', t.id, new.id, new.author_name, public.general_push_body(new.parts),
             jsonb_build_object('kind', 'reply', 'orgId', t.org_id, 'route', '/general'),
             t.id::text
      from public.memberships m
      where m.org_id = t.org_id
        and m.user_id is distinct from new.author_user
        and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
        and public.wants_push(m.user_id, t.org_id, null, 'general')
      on conflict do nothing;
      return null;
    end if;

    if new.state not in ('done', 'failed') or (tg_op = 'UPDATE' and old.state is distinct from 'working')
       or (new.state = 'done' and new.ping in ('informa', 'aviso')) then
      return null;
    end if;
    select q.author_user into asker from public.messages q where q.id = new.reply_to and q.author_kind = 'person';
    if asker is null then
      return null;
    end if;
    insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id)
    select asker, t.org_id, 'reply', t.id, new.id, new.author_name,
           case new.state when 'done' then 'Te ha contestado en General' else 'No ha podido acabar' end,
           jsonb_build_object('kind', 'reply', 'orgId', t.org_id, 'route', '/general'),
           t.id::text
    where exists (select 1 from public.memberships m where m.org_id = t.org_id and m.user_id = asker)
      and exists (select 1 from public.device_tokens d where d.user_id = asker)
      and public.wants_push(asker, t.org_id, null, 'general')
    on conflict do nothing;
    return null;
  end if;

  if new.author_kind <> 'agent' or new.state not in ('done', 'failed')
     or (tg_op = 'UPDATE' and old.state is distinct from 'working') then
    return null;
  end if;

  route := case t.kind
    when 'draft' then '/nuevo-agente?draft=' || (select x.id::text from public.agent_drafts x where x.thread_id = t.id)
    else '/chat/' || t.agent_id
  end;
  select q.author_user into asker from public.messages q where q.id = new.reply_to and q.author_kind = 'person';

  -- A draft's conversation is the owners' who build it, as before: they are building with it, every word is for them.
  if t.kind = 'draft' then
    insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id)
    select m.user_id, t.org_id, 'reply', t.id, new.id, new.author_name,
           case new.state when 'done' then 'Te ha contestado' else 'No ha podido acabar' end,
           jsonb_build_object('kind', 'reply', 'orgId', t.org_id, 'route', route),
           t.id::text
    from public.memberships m
    where m.org_id = t.org_id
      and public.follows_thread(t.id, m.user_id)
      and public.thread_level_for(t.id, m.user_id) <> 'none'
      and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
      and public.wants_push(m.user_id, t.org_id, t.agent_id, case new.state when 'done' then 'reply' else 'failed' end)
    on conflict do nothing;
    return null;
  end if;

  if new.state = 'failed' then
    -- Only someone who was waiting hears it could not finish; a run nobody asked for goes to the summary.
    insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id)
    select asker, t.org_id, 'reply', t.id, new.id, new.author_name, 'No ha podido acabar',
           jsonb_build_object('kind', 'reply', 'orgId', t.org_id, 'route', route),
           t.id::text
    where asker is not null
      and public.thread_level_for(t.id, asker) <> 'none'
      and exists (select 1 from public.memberships m where m.org_id = t.org_id and m.user_id = asker)
      and exists (select 1 from public.device_tokens d where d.user_id = asker)
      and public.wants_push(asker, t.org_id, t.agent_id, 'failed')
    on conflict do nothing;
    return null;
  end if;

  if new.ping not in ('contesta', 'te_necesita') then
    return null;
  end if;

  insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id, send_after)
  select m.user_id, t.org_id, 'reply', t.id, new.id, new.author_name,
         case new.ping when 'te_necesita' then 'Te necesita' else 'Te ha contestado' end,
         jsonb_build_object('kind', 'reply', 'orgId', t.org_id, 'route', route),
         t.id::text,
         case new.ping when 'te_necesita' then public.push_hold_until(m.user_id) end
  from public.memberships m
  where m.org_id = t.org_id
    and (m.user_id = asker
         or public.mentions_member(new.parts, t.org_id, m.user_id)
         or (new.ping = 'te_necesita' and public.follows_agent(m.user_id, t.agent_id)))
    and public.thread_level_for(t.id, m.user_id) <> 'none'
    and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
    and public.wants_push(m.user_id, t.org_id, t.agent_id, 'reply')
  on conflict do nothing;
  return null;
end;
$$;

-- Three failures in a row ---------------------------------------------------------------------------------------

/**
 * A run nobody asked for that fails tells nobody (messages_notify); the third failure in a row of an agent's
 * unasked runs tells its organisation's owners, once per streak, held at night.
 */
create function public.agent_runs_fail_streak()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  streak integer;
  agent_name text;
begin
  -- How many of the agent's finished runs, newest first, are unasked failures before the first that is not.
  with ordered as (
    select (r.state = 'failed' and r.requested_by is null) as unasked_failure,
           row_number() over (order by r.finished_at desc nulls last, r.started_at desc) as n
    from public.agent_runs r
    where r.agent_id = new.agent_id and r.state in ('done', 'failed')
  )
  select coalesce((select min(o.n) - 1 from ordered o where not o.unasked_failure), (select count(*) from ordered))
  into streak;
  -- Exactly the third in a row: the fourth and later would tell again.
  if streak <> 3 then
    return null;
  end if;

  select a.name into agent_name from public.agents a where a.id = new.agent_id;
  insert into public.push_outbox (user_id, org_id, kind, title, body, data, collapse_id, send_after)
  select m.user_id, new.org_id, 'notice', agent_name, 'Ha fallado tres veces seguidas',
         jsonb_build_object('kind', 'notice', 'orgId', new.org_id, 'route', '/chat/' || new.agent_id),
         'fails:' || new.id,
         public.push_hold_until(m.user_id)
  from public.memberships m
  where m.org_id = new.org_id and m.role = 'owner'
    and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
    and public.wants_push(m.user_id, new.org_id, new.agent_id, 'failed')
  on conflict do nothing;
  return null;
end;
$$;

revoke execute on function public.agent_runs_fail_streak() from public, anon, authenticated;

create trigger agent_runs_fail_streak
  after update of state on public.agent_runs
  for each row
  when (new.state = 'failed' and old.state = 'running' and new.requested_by is null)
  execute function public.agent_runs_fail_streak();

-- A decision due within a day ------------------------------------------------------------------------------------

alter table public.decisions add column due_pushed_at timestamptz;

/**
 * Tells at once of each open decision due today or tomorrow (Madrid), once: «<its agent> · Te necesita» to whoever
 * follows that agent (its agent_id, the agent of the message that asked it, or the agent named as proposing it),
 * or to every member when there is none; held at night, never to
 * someone who put it aside. Returns how many decisions it told of. The engine's tick calls it.
 */
create function public.queue_due_decisions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  told integer := 0;
begin
  for d in
    select dc.id, dc.org_id, o.name as org_name,
           coalesce(
             dc.agent_id,
             (select m.author_agent from public.messages m where m.id = dc.origin_message and m.author_kind = 'agent'),
             (select a.id from public.agents a
              where a.org_id = dc.org_id and (lower(a.name) = lower(dc.proposed_by) or a.slug = dc.proposed_by)
              order by a.created_at limit 1)
           ) as agent_id
    from public.decisions dc
    join public.organizations o on o.id = dc.org_id
    where dc.answer is null and dc.closed_at is null and dc.due_pushed_at is null
      and dc.due_on is not null
      and dc.due_on <= (now() at time zone 'Europe/Madrid')::date + 1
    for update of dc skip locked
  loop
    insert into public.push_outbox (user_id, org_id, kind, title, body, data, collapse_id, send_after)
    select ms.user_id, d.org_id, 'notice',
           coalesce((select a.name from public.agents a where a.id = d.agent_id), d.org_name), 'Te necesita',
           jsonb_build_object('kind', 'notice', 'orgId', d.org_id, 'route', '/decisiones'),
           'due:' || d.id,
           public.push_hold_until(ms.user_id)
    from public.memberships ms
    where ms.org_id = d.org_id
      and exists (select 1 from public.device_tokens t where t.user_id = ms.user_id)
      and (d.agent_id is null or public.follows_agent(ms.user_id, d.agent_id))
      and (d.agent_id is null or public.agent_level_for(d.agent_id, ms.user_id) <> 'none')
      and public.wants_push(ms.user_id, d.org_id, d.agent_id, case when d.agent_id is null then 'daily' else 'reply' end)
      and not exists (
        select 1 from public.decision_snoozes s
        where s.decision_id = d.id and s.user_id = ms.user_id and s.until > now()
      )
    on conflict do nothing;
    update public.decisions x set due_pushed_at = now() where x.id = d.id;
    told := told + 1;
  end loop;
  return told;
end;
$$;

revoke execute on function public.queue_due_decisions() from public, anon, authenticated;
grant execute on function public.queue_due_decisions() to service_role;

-- The summary's news ---------------------------------------------------------------------------------------------

drop function public.daily_push_candidates();

/**
 * As 20261210300000_push_settings.sql's, and also `news`: the messages of the agents a person follows that told
 * nobody (`informa`, a run nobody asked for that failed) and they have not read, since their last summary or a day
 * at most; `news_agent` / `news_agent_id` name the agent when they are all one's. A person with either is a candidate.
 */
create function public.daily_push_candidates()
returns table (user_id uuid, time_zone text, daily_hour integer, org_id uuid, org_name text, waiting integer,
               news integer, news_agent text, news_agent_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with people as (
    select distinct on (d.user_id) d.user_id, d.time_zone
    from public.device_tokens d
    order by d.user_id, d.updated_at desc
  )
  select p.user_id, p.time_zone, coalesce(pp.daily_hour, 9)::integer, o.id, o.name, w.waiting,
         n.news, case when n.agents = 1 then n.agent_name end, case when n.agents = 1 then n.agent_id end
  from people p
  left join public.push_preferences pp on pp.user_id = p.user_id
  join public.memberships ms on ms.user_id = p.user_id
  join public.organizations o on o.id = ms.org_id
  cross join lateral (
    select (
      (select count(*) from public.decisions dc
       where dc.org_id = ms.org_id and dc.answer is null and dc.closed_at is null
         and not exists (
           select 1 from public.decision_snoozes s
           where s.decision_id = dc.id and s.user_id = p.user_id and s.until > now()
         ))
      + (select count(*) from public.agent_actions a
         where a.org_id = ms.org_id and a.status = 'pending'
           and (case when a.decider = 'requester' then a.requested_by = p.user_id else ms.role = 'owner' end)
           and public.thread_level_for(a.thread_id, p.user_id) <> 'none'
           and not exists (
             select 1 from public.action_snoozes s
             where s.action_id = a.id and s.user_id = p.user_id and s.until > now()
           ))
    )::integer as waiting
  ) w
  cross join lateral (
    select count(*)::integer as news, count(distinct t.agent_id)::integer as agents,
           min(t.agent_id::text)::uuid as agent_id,
           min(a.name) as agent_name
    from public.messages m
    join public.threads t on t.id = m.thread_id and t.kind = 'agent'
    join public.agents a on a.id = t.agent_id
    left join public.thread_reads r on r.thread_id = t.id and r.user_id = p.user_id
    where t.org_id = ms.org_id
      and m.author_kind = 'agent' and m.import_key is null and m.stopped_at is null
      and ((m.state = 'done' and m.ping = 'informa') or (m.state = 'failed' and m.reply_to is null))
      and coalesce(m.finished_at, m.created_at) > greatest(
        now() - interval '1 day',
        coalesce((select max(x.created_at) from public.push_outbox x where x.user_id = p.user_id and x.kind = 'daily'), '-infinity'))
      and coalesce(m.finished_at, m.created_at) > coalesce(r.read_at, '-infinity')
      and public.follows_agent(p.user_id, t.agent_id)
      and public.thread_level_for(t.id, p.user_id) <> 'none'
      and public.wants_push(p.user_id, ms.org_id, t.agent_id, 'reply')
  ) n
  where (w.waiting > 0 or n.news > 0)
    and public.wants_push(p.user_id, o.id, null, 'daily')
  order by p.user_id, o.name;
$$;

revoke execute on function public.daily_push_candidates() from public, anon, authenticated;
grant execute on function public.daily_push_candidates() to service_role;

-- Answering whoever asked -----------------------------------------------------------------------------------------

/**
 * As 20261129100000_direccion_main_agent.sql's post_in_thread, as the answer to `asker`'s latest message in the
 * chat: a run they asked for from it (delegation.ts) answers them, so it is `contesta` and tells them. The old
 * function stays for an engine that does not call this one yet.
 */
create function public.post_in_thread_answering(target_thread uuid, target_agent uuid, body text, asker uuid)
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
          (select q.id from public.messages q
           where q.thread_id = t.id and q.author_kind = 'person' and q.author_user = asker
           order by q.created_at desc limit 1))
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = t.id;
  return msg.id;
end;
$$;

revoke execute on function public.post_in_thread_answering(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.post_in_thread_answering(uuid, uuid, text, uuid) to service_role;
