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
-- - hold_questions: applies it, from the engine's tick and as a question arrives. Only in organisations with
--   runs_between_answers.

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

/**
 * Puts before each person the questions that fit in their day, and holds the rest until the next morning; for the
 * members of one organisation, or of all that have the limit. Among those waiting, first the ones that free the most
 * work, each day waited counting as one more, so none waits for ever. Returns how many are held.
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

    insert into public.asked_questions (decision_id, user_id, org_id, day, beside_limit)
    select d.id, person.user_id, d.org_id, today, true
    from public.decisions d
    join public.organizations o on o.id = d.org_id and o.runs_between_answers
    join public.memberships ms on ms.org_id = d.org_id and ms.user_id = person.user_id
    where d.answer is null and d.closed_at is null
      and (d.due_on is not null
           or exists (select 1 from public.messages m join public.messages q on q.id = m.reply_to
                      where m.id = d.origin_message and q.author_user = person.user_id))
    on conflict do nothing;

    select person.a_day - count(*) into room
    from public.asked_questions a
    where a.user_id = person.user_id and a.day = today and not a.beside_limit;

    insert into public.asked_questions (decision_id, user_id, org_id, day)
    select d.id, person.user_id, d.org_id, today
    from public.decisions d
    join public.organizations o on o.id = d.org_id and o.runs_between_answers
    join public.memberships ms on ms.org_id = d.org_id and ms.user_id = person.user_id
    where d.answer is null and d.closed_at is null
      and not exists (select 1 from public.asked_questions a where a.decision_id = d.id and a.user_id = person.user_id)
      and not exists (select 1 from public.decision_snoozes s
                      where s.decision_id = d.id and s.user_id = person.user_id and not s.held and s.until > now())
    order by public.work_freed(d.id) + coalesce((
        select floor(extract(epoch from now() - s.created_at) / 86400)
        from public.decision_snoozes s
        where s.decision_id = d.id and s.user_id = person.user_id and s.held), 0) desc,
      d.created_on, d.id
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
 * them the day they are asked. One the person is @mentioned in still is.
 */
create function public.push_waits_with_its_question()
returns trigger
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (
       select 1 from public.messages m
       where m.id = new.message_id and m.ping = 'te_necesita' and not public.mentions_member(m.parts, new.org_id, new.user_id)
     )
     and exists (select 1 from public.decisions d where d.origin_message = new.message_id)
     and not exists (
       select 1 from public.decisions d
       where d.origin_message = new.message_id
         and not exists (
           select 1 from public.decision_snoozes s
           where s.decision_id = d.id and s.user_id = new.user_id and s.held and s.until > now()
         )
     ) then
    return null;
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
  insert into public.decision_snoozes (decision_id, user_id, org_id, until)
  values (d.id, auth.uid(), d.org_id, until)
  on conflict (decision_id, user_id) do update set until = excluded.until, created_at = now(), held = false
  returning * into s;
  insert into public.asked_questions (decision_id, user_id, org_id, day, beside_limit)
  select d.id, auth.uid(), d.org_id, q.day, true
  from public.question_day(auth.uid()) q
  where exists (select 1 from public.organizations o where o.id = d.org_id and o.runs_between_answers)
  on conflict do nothing;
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
