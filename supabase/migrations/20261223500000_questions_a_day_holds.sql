-- What a fresh review of 20261223300000_questions_a_day.sql found:
--
-- - hold_questions: a question a run asks in answer to a person's own message is told by the message that carries its
--   card, which every run's answer leaves the same way; agent_runs never holds both messages at once. «Te necesita» of
--   a question held after its push was queued waits for the morning too, for who has no daily summary; and only
--   «Te necesita» is taken out, never an aviso.
-- - question_answered_was_asked: one the person answered while it waited, and then took back, stays in front of them.
-- - asked_agent_work: a proposal nobody answered yet is one already asked (`not null` had dropped it).

/** As 20261223300000_questions_a_day.sql's, but for the answers of runs and the pushes, above. */
create or replace function public.hold_questions(target_org uuid default null)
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
           -- A run's question is tied to its answer only by the card in it.
           or exists (select 1 from public.messages m join public.messages q on q.id = m.reply_to
                      where m.org_id = d.org_id and m.author_kind = 'agent' and m.parts @> '[{"type": "decision"}]'
                        and m.author_agent = d.agent_id and m.created_at > now() - interval '2 days'
                        and q.author_user = person.user_id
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
  -- To who has no summary it goes the morning they are asked, however many mornings that takes.
  delete from public.push_outbox o
  using public.messages m
  where m.id = o.message_id and m.ping = 'te_necesita'
    and o.sent_at is null and o.claimed_at is null and o.kind = 'reply'
    and public.only_held_questions(o.message_id, o.user_id) and public.wants_push(o.user_id, o.org_id, null, 'daily');
  update public.push_outbox o
  set send_after = (select q.next_morning from public.question_day(o.user_id) q)
  from public.messages m
  where m.id = o.message_id and m.ping = 'te_necesita'
    and o.sent_at is null and o.claimed_at is null and o.kind = 'reply'
    and public.only_held_questions(o.message_id, o.user_id)
    and o.send_after is distinct from (select q.next_morning from public.question_day(o.user_id) q);
  return held_now;
end;
$$;

/** Who answers a question saw it: it is asked, beside their day's number, and no longer held if they take the answer back. */
create function public.question_answered_was_asked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- In hold_questions' order, so the two never wait for each other.
  insert into public.asked_questions (decision_id, user_id, org_id, day, beside_limit)
  select new.id, auth.uid(), new.org_id, q.day, true
  from public.question_day(auth.uid()) q
  where exists (select 1 from public.organizations o where o.id = new.org_id and o.runs_between_answers)
  on conflict do nothing;
  delete from public.decision_snoozes s where s.decision_id = new.id and s.user_id = auth.uid() and s.held;
  return null;
end;
$$;

revoke execute on function public.question_answered_was_asked() from public, anon, authenticated;

create trigger question_answered_was_asked
  after update of answer on public.decisions
  for each row when (old.answer is null and new.answer is not null and auth.uid() is not null)
  execute function public.question_answered_was_asked();

/** As 20261223300000_questions_a_day.sql's, with the proposals still waiting for an answer. */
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
    and not (d.answer is not distinct from 'ok' and d.answered_at < now() - interval '14 days' and public.agent_work_not_started(m));
$$;
