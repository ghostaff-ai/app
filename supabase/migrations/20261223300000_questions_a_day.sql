-- The company runs between its people's answers (docs/plans/ongoing/company-runs-between-answers.md), slice 3: a
-- person is asked at most a few questions a day (five, or the number they choose), those that free the most work
-- first; the rest wait for the next morning.
--
-- - A question that waits is one put aside for that person until the next morning, as «Más tarde» does
--   (decision_snoozes, now with `held`): the deck, the daily summary and the due-date push already leave those out, and
--   «Verlas ahora» still shows them. A person's own «Más tarde» is never touched.
-- - asked_questions: when each question was first put before each person. What was asked once stays asked: it is
--   never hidden again, and a question left unanswered takes no room from the next day's.
-- - Never waits, and takes nobody's place: one with a date (what cannot wait says until when), and one an agent asks
--   a person in answer to their own message.
-- - work_freed: what orders them, from what the database saw, never from what the agent says of its own question.
-- - Where the switch is turned on with questions already open, they count as new: a day's worth shows, the rest wait.
-- - hold_questions: applies it, from the engine's tick and as a question arrives. Only in organisations with
--   runs_between_answers.
-- - Besides, for approved work: a piece the engine claimed and never started is tried again (claim_agent_work).

alter table public.push_preferences
  add column questions_a_day smallint not null default 5 check (questions_a_day between 1 and 20);

alter table public.decision_snoozes add column held boolean not null default false;

create table public.asked_questions (
  decision_id uuid not null references public.decisions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  asked_at timestamptz not null default now(),
  -- The person's day it was asked on (question_day): the limit counts these.
  day date not null,
  -- Asked without counting: dated, or in answer to the person themselves, or they reached it on their own.
  beside_limit boolean not null default false,
  primary key (decision_id, user_id)
);

create index asked_questions_day on public.asked_questions (user_id, day);
create index asked_questions_org on public.asked_questions (org_id, asked_at);

alter table public.asked_questions enable row level security;

create policy "people read what they were asked"
  on public.asked_questions for select to authenticated
  using (user_id = auth.uid() and public.is_member(org_id));

revoke insert, update, delete, truncate on public.asked_questions from anon, authenticated;
grant select on public.asked_questions to authenticated, service_role;

/**
 * The person's day for questions at `at`, and when the next one starts: 8:00 in their phone's time zone (Madrid for one
 * the database doesn't know), the hour «Más tarde» brings a card back.
 */
create function public.question_day(person uuid, at timestamptz default now())
returns table (day date, next_morning timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  zone text;
  here timestamp;
begin
  select d.time_zone into zone from public.device_tokens d where d.user_id = person order by d.updated_at desc limit 1;
  zone := coalesce(zone, 'Europe/Madrid');
  begin
    here := at at time zone zone;
  exception when invalid_parameter_value then
    zone := 'Europe/Madrid';
    here := at at time zone zone;
  end;
  day := (here - interval '8 hours')::date;
  next_morning := ((day + 1) + interval '8 hours') at time zone zone;
  return next;
end;
$$;

revoke execute on function public.question_day(uuid, timestamptz) from public, anon, authenticated;

/**
 * How much work an answer frees: the last week's runs of the agent it is about that found nothing to do for want of a
 * person's word (agent_runs.nothing_why), and the work the weekly review tied to it: a piece is one, a rule at least two.
 */
create function public.work_freed(target_decision uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (
    (select count(*) from public.agent_runs r
     where r.agent_id = coalesce(m.agent_id, d.agent_id)
       and r.started_at > now() - interval '7 days'
       and r.nothing_why in ('no_approved_work', 'waiting_person'))
    + case when m.rule is not null then 2 when m.brief is not null then 1 else 0 end
  )::integer
  from public.decisions d
  left join public.agent_mandates m on m.decision_id = d.id
  where d.id = target_decision;
$$;

revoke execute on function public.work_freed(uuid) from public, anon, authenticated;

/** Whether a message asks this person only questions that wait for their next morning, and does not @mention them. */
create function public.only_held_questions(target_message uuid, person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with asked as (
    select d.id from public.decisions d where d.origin_message = target_message
    union
    select (p->>'decisionId')::uuid
    from public.messages m, jsonb_array_elements(m.parts) p
    where m.id = target_message and p->>'type' = 'decision'
  )
  select exists (select 1 from asked)
    and not exists (
      select 1 from asked a
      where not exists (
        select 1 from public.decision_snoozes s
        where s.decision_id = a.id and s.user_id = person and s.held and s.until > now()
      )
    )
    and not exists (select 1 from public.messages m where m.id = target_message and public.mentions_member(m.parts, m.org_id, person));
$$;

revoke execute on function public.only_held_questions(uuid, uuid) from public, anon, authenticated;

/**
 * Puts before each person the questions that fit in their day, and holds the rest until the next morning; for the
 * members of one organisation, or of all that have the limit. Among those waiting, first the ones that free the most
 * work, each day waited counting as one more and the work as seven at most, so none waits for ever. Returns how many are held.
 *
 * A hold ends ten minutes after the morning it waits for: by then the tick has chosen the new day's, and if the engine
 * is down, everything shows.
 */
create function public.hold_questions(target_org uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  person record;
  today date;
  morning timestamptz;
  room integer;
  held_now integer := 0;
  n integer;
begin
  -- One at a time: two could each see the last place free.
  perform pg_advisory_xact_lock(hashtext('hold_questions'));

  delete from public.decision_snoozes s
  using public.organizations o
  where s.held and o.id = s.org_id and not o.runs_between_answers and (target_org is null or o.id = target_org);

  for person in
    select ms.user_id, coalesce(max(p.questions_a_day), 5) as a_day
    from public.memberships ms
    join public.organizations o on o.id = ms.org_id and o.runs_between_answers
    left join public.push_preferences p on p.user_id = ms.user_id
    group by ms.user_id
    having target_org is null or bool_or(ms.org_id = target_org)
    order by ms.user_id
  loop
    select q.day, q.next_morning into today, morning from public.question_day(person.user_id) q;

    insert into public.asked_questions as earlier (decision_id, user_id, org_id, day, beside_limit)
    select d.id, person.user_id, d.org_id, today, true
    from public.decisions d
    join public.organizations o on o.id = d.org_id and o.runs_between_answers
    join public.memberships ms on ms.org_id = d.org_id and ms.user_id = person.user_id
    where d.answer is null and d.closed_at is null
      and (d.due_on is not null
           or exists (select 1 from public.messages m join public.messages q on q.id = m.reply_to
                      where m.id = d.origin_message and q.author_user = person.user_id)
           or exists (select 1 from public.agent_runs r join public.messages m on m.id = r.message_id
                      where r.agent_id = d.agent_id and r.requested_by = person.user_id and r.asked_message is not null
                        and r.started_at > now() - interval '2 days'
                        and m.parts @> jsonb_build_array(jsonb_build_object('type', 'decision', 'decisionId', d.id))))
    -- Known only after it was asked: it gives its place back.
    on conflict (decision_id, user_id) do update set beside_limit = true where not earlier.beside_limit;

    -- From midnight to the morning nobody is asked: the night's questions are chosen together. One that left without an
    -- answer gives its place back.
    select case when morning - now() <= interval '8 hours' then 0 else person.a_day - count(*) end into room
    from public.asked_questions a
    join public.decisions d on d.id = a.decision_id
    where a.user_id = person.user_id and a.day = today and not a.beside_limit
      and not (d.closed_at is not null and d.answer is null);

    insert into public.asked_questions (decision_id, user_id, org_id, day)
    select d.id, person.user_id, d.org_id, today
    from public.decisions d
    join public.organizations o on o.id = d.org_id and o.runs_between_answers
    join public.memberships ms on ms.org_id = d.org_id and ms.user_id = person.user_id
    where d.answer is null and d.closed_at is null
      and not exists (select 1 from public.asked_questions a where a.decision_id = d.id and a.user_id = person.user_id)
      and not exists (select 1 from public.decision_snoozes s
                      where s.decision_id = d.id and s.user_id = person.user_id and not s.held and s.until > now())
    order by least(public.work_freed(d.id), 7) + coalesce((
        select floor(extract(epoch from now() - s.created_at) / 86400)
        from public.decision_snoozes s
        where s.decision_id = d.id and s.user_id = person.user_id and s.held), 0) desc,
      public.work_freed(d.id) desc, d.created_on, d.id
    limit greatest(room, 0);

    delete from public.decision_snoozes s
    where s.user_id = person.user_id and s.held
      and exists (select 1 from public.asked_questions a where a.decision_id = s.decision_id and a.user_id = s.user_id);

    insert into public.decision_snoozes as mine (decision_id, user_id, org_id, until, held)
    select d.id, person.user_id, d.org_id, morning + interval '10 minutes', true
    from public.decisions d
    join public.organizations o on o.id = d.org_id and o.runs_between_answers
    join public.memberships ms on ms.org_id = d.org_id and ms.user_id = person.user_id
    where d.answer is null and d.closed_at is null
      and not exists (select 1 from public.asked_questions a where a.decision_id = d.id and a.user_id = person.user_id)
    on conflict (decision_id, user_id) do update set until = excluded.until, held = true
      where (mine.held or mine.until <= now()) and (mine.until, mine.held) is distinct from (excluded.until, true);

    select count(*) into n
    from public.decision_snoozes s join public.decisions d on d.id = s.decision_id
    where s.user_id = person.user_id and s.held and s.until > now() and d.answer is null and d.closed_at is null;
    held_now := held_now + n;
  end loop;

  -- A run's message is posted before its questions are known here: its push waited for this (push_waits_with_its_question).
  delete from public.push_outbox o
  where o.sent_at is null and o.claimed_at is null and o.kind = 'reply' and o.message_id is not null
    and public.only_held_questions(o.message_id, o.user_id) and public.wants_push(o.user_id, o.org_id, null, 'daily');
  return held_now;
end;
$$;

revoke execute on function public.hold_questions(uuid) from public, anon, authenticated;
grant execute on function public.hold_questions(uuid) to service_role;

/**
 * As a question arrives, before anyone sees it or its push goes out. A failure here never loses the question: it shows,
 * and the tick holds it a minute later.
 */
create function public.hold_arriving_questions()
returns trigger
language plpgsql
security definer
set search_path = ''
-- Never waits long for the tick: past this it fails as any other, below, and the question is stored.
set lock_timeout = '1500ms'
as $$
declare
  target uuid;
begin
  if tg_op = 'INSERT' then
    for target in
      select distinct n.org_id from arrived n join public.organizations o on o.id = n.org_id and o.runs_between_answers
      where n.answer is null and n.closed_at is null
    loop
      perform public.hold_questions(target);
    end loop;
  elsif exists (select 1 from public.organizations o where o.id = new.org_id and o.runs_between_answers) then
    perform public.hold_questions(new.org_id);
  end if;
  return null;
exception when others then
  raise warning 'hold_arriving_questions: %', sqlerrm;
  return null;
end;
$$;

revoke execute on function public.hold_arriving_questions() from public, anon, authenticated;

create trigger hold_arriving_questions
  after insert on public.decisions
  referencing new table as arrived
  for each statement execute function public.hold_arriving_questions();

-- The message that asked it is known only once the record is synced; it may answer the very person asked.
create trigger hold_question_of_message
  after update of origin_message on public.decisions
  for each row when (old.origin_message is distinct from new.origin_message and new.answer is null and new.closed_at is null)
  execute function public.hold_arriving_questions();

/**
 * «Te necesita» for a message whose questions all wait for the person's next morning is not sent: the summary counts
 * them the day they are asked. To who has no summary it goes that morning. A message nobody asked for may be a run's,
 * whose questions reach the database after it: it waits two minutes for them.
 */
create function public.push_waits_with_its_question()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.messages m join public.organizations o on o.id = m.org_id and o.runs_between_answers
    where m.id = new.message_id and m.ping = 'te_necesita'
  ) then
    return new;
  end if;
  if public.only_held_questions(new.message_id, new.user_id) then
    if public.wants_push(new.user_id, new.org_id, null, 'daily') then
      return null;
    end if;
    new.send_after := greatest(new.send_after, (select q.next_morning from public.question_day(new.user_id) q));
  elsif exists (select 1 from public.messages m where m.id = new.message_id and m.reply_to is null) then
    new.send_after := greatest(new.send_after, now() + interval '2 minutes');
  end if;
  return new;
end;
$$;

revoke execute on function public.push_waits_with_its_question() from public, anon, authenticated;

create trigger push_waits_with_its_question
  before insert on public.push_outbox
  for each row when (new.message_id is not null)
  execute function public.push_waits_with_its_question();

/** As 20261124600000_decision_snoozes.sql's; a question the person puts aside is one they saw, so it is asked and theirs. */
create or replace function public.snooze_decision(target_decision uuid, until timestamptz)
returns public.decision_snoozes
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  s public.decision_snoozes;
begin
  select * into d from public.decisions where id = target_decision;
  if not found or not public.is_member(d.org_id) then
    raise exception 'decision not found' using errcode = 'P0002';
  end if;
  if until <= now() or until > now() + interval '30 days' then
    raise exception 'until must be within the next 30 days' using errcode = '22023';
  end if;
  -- In hold_questions' order, so the two never wait for each other.
  insert into public.asked_questions (decision_id, user_id, org_id, day, beside_limit)
  select d.id, auth.uid(), d.org_id, q.day, true
  from public.question_day(auth.uid()) q
  where exists (select 1 from public.organizations o where o.id = d.org_id and o.runs_between_answers)
  on conflict do nothing;
  insert into public.decision_snoozes (decision_id, user_id, org_id, until)
  values (d.id, auth.uid(), d.org_id, until)
  on conflict (decision_id, user_id) do update set until = excluded.until, created_at = now(), held = false
  returning * into s;
  return s;
end;
$$;

/** The caller is asked at most this many questions a day, where their organisation has the limit. */
create function public.set_questions_a_day(a_day integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if a_day is null or a_day not between 1 and 20 then
    raise exception 'a_day must be 1 to 20' using errcode = '22023';
  end if;
  insert into public.push_preferences (user_id, questions_a_day) values (auth.uid(), a_day)
  on conflict (user_id) do update set questions_a_day = excluded.questions_a_day, updated_at = now();
end;
$$;

revoke execute on function public.set_questions_a_day(integer) from public, anon;
grant execute on function public.set_questions_a_day(integer) to authenticated;

-- Approved work (20261223200000_agent_mandates.sql) ----------------------------------------------------------------

/**
 * Whether an approved piece of work is still to start: never claimed, or claimed over ten minutes ago with no run to
 * show for it, because the engine stopped in between.
 */
create function public.agent_work_not_started(m public.agent_mandates)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select m.started_at is null
    or (m.started_at < now() - interval '10 minutes'
        and not exists (select 1 from public.agent_runs r
                        where r.agent_id = m.agent_id and r.brief = m.brief and r.started_at > m.started_at - interval '1 minute'));
$$;

revoke execute on function public.agent_work_not_started(public.agent_mandates) from public, anon, authenticated;

/** As 20261223200000_agent_mandates.sql's, and also what was claimed and never started. */
create or replace function public.approved_agent_work()
returns table (decision_id uuid, org_id uuid, agent_id uuid, brief text, approved_by uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.decision_id, m.org_id, m.agent_id, m.brief, a.answered_by
  from public.agent_mandates m
  join public.decisions d on d.id = m.decision_id
  join public.organizations o on o.id = m.org_id
  join public.answers a on a.source = 'decision' and a.decision_id = m.decision_id
  where m.brief is not null
    and public.agent_work_not_started(m)
    and o.runs_between_answers
    and d.answer = 'ok'
    and d.written_back_at is not null
    and a.answer = 'ok'
    and a.answered_by is not null
    and a.undone_at is null
    and a.answered_at > now() - interval '14 days'
  order by a.answered_at;
$$;

/** The engine takes one to start; false when another tick has it or it started. */
create function public.claim_agent_work(target_decision uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with taken as (
    update public.agent_mandates m set started_at = now()
    where m.decision_id = target_decision and m.brief is not null and public.agent_work_not_started(m)
    returning 1
  )
  select exists (select 1 from taken);
$$;

revoke execute on function public.claim_agent_work(uuid) from public, anon, authenticated;
grant execute on function public.claim_agent_work(uuid) to service_role;

/** As 20261223200000_agent_mandates.sql's, but work approved that nobody could start in two weeks may be asked again. */
create or replace function public.asked_agent_work(target_org uuid, since timestamptz)
returns table (agent_id uuid, source_path text, source_quote text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.agent_id, m.source_path, m.source_quote
  from public.agent_mandates m
  join public.decisions d on d.id = m.decision_id
  where m.org_id = target_org
    and m.brief is not null
    and ((d.answer is null and d.closed_at is null) or (d.answer is not null and d.answered_at >= since))
    and not (d.answer = 'ok' and d.answered_at < now() - interval '14 days' and public.agent_work_not_started(m));
$$;
