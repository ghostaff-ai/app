-- Who may not see an agent does not see its decisions, nor answers them, puts them aside, or is counted or asked them
-- (Álvaro, 2026-12-23), as with its chat, its trays and its answers.
--
-- - sees_decision: the rule, asked by every function that takes a person to a decision. A decision whose agent the
--   database does not know is every member's, as before.
-- - readable_decisions: the same rule for all the signed-in person may read, asked once per query as readable_threads is
--   (20261218300000_fast_chat_policies.sql). The policies look rows up in it; decision_access.test.sql holds the two to
--   the same answer.
-- - A decision is also a file of the record's copy, por-decidir/<id>.yaml: it follows its decision.
-- - decisions.owners_only: a removed agent leaves its decisions without one; where some member could not see it, they
--   stay the owners' instead of becoming everyone's, until an agent takes them up again.
-- - Below, the functions as they were but for that.

alter table public.decisions add column owners_only boolean not null default false;

create function public.sees_decision(d public.decisions, person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = d.org_id and m.user_id = person
      and (m.role = 'owner'
           or case when d.agent_id is null then not d.owners_only
                   else public.agent_level_for(d.agent_id, person) <> 'none' end));
$$;

revoke execute on function public.sees_decision(public.decisions, uuid) from public, anon, authenticated;

/** The decisions the signed-in person may read: the set the policies look rows up in. */
create function public.readable_decisions()
returns table (id uuid, org_id uuid, record_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.org_id, d.record_id
  from public.memberships m
  join public.decisions d on d.org_id = m.org_id
  left join public.agents a on a.id = d.agent_id
  left join public.agent_access x on x.agent_id = d.agent_id and x.user_id = m.user_id
  where m.user_id = auth.uid()
    and (m.role = 'owner'
         or case when d.agent_id is null then not d.owners_only else coalesce(x.level, a.member_default) <> 'none' end);
$$;

revoke execute on function public.readable_decisions() from public, anon;
grant execute on function public.readable_decisions() to authenticated;

drop policy "members read their organisation's decisions" on public.decisions;
create policy "members read the decisions of the agents they may see"
  on public.decisions for select to authenticated
  using ((id, org_id) in (select r.id, r.org_id from public.readable_decisions() r));

-- A decision's file with no decision yet (the sync has not brought it, or could not read it) is the owners'.
drop policy "members read their organisation's record" on public.record_files;
create policy "members read their organisation's record"
  on public.record_files for select to authenticated
  using (public.can_read_record_file(org_id, agent_slug)
         and (path !~ '^por-decidir/.*\.ya?ml$'
              or (org_id, substring(path from '([^/]+)\.ya?ml$')) in (select r.org_id, r.record_id from public.readable_decisions() r)
              or public.is_owner(org_id)));

-- An answer without its agent follows its decision.
drop policy "members read answers of the agents they may see" on public.answers;
create policy "members read answers of the agents they may see"
  on public.answers for select to authenticated
  using (public.is_member(org_id) and (
    (agent_id is not null and public.agent_level(agent_id) <> 'none')
    or (agent_id is null and source = 'decision' and (decision_id is null or exists (select 1 from public.decisions d where d.id = decision_id)))));

create function public.keep_decisions_of_hidden_agent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.member_default = 'none' or exists (select 1 from public.agent_access x where x.agent_id = old.id and x.level = 'none') then
    update public.decisions d set owners_only = true where d.agent_id = old.id;
  end if;
  return old;
end;
$$;

revoke execute on function public.keep_decisions_of_hidden_agent() from public, anon, authenticated;

create trigger keep_decisions_of_hidden_agent
  before delete on public.agents
  for each row execute function public.keep_decisions_of_hidden_agent();

create or replace function public.answer_decision(
  decision_id uuid,
  answer text default null,
  note text default null,
  signed_text text default null,
  option_id text default null
)
returns public.decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  signer text;
  chosen_answer text := answer;
  chosen_option text := nullif(trim(option_id), '');
begin
  select * into d from public.decisions where id = decision_id for update;
  if not found or not public.sees_decision(d, auth.uid()) then
    -- Same error either way: a non-member learns nothing about the row.
    raise exception 'decision not found' using errcode = 'P0002';
  end if;

  if chosen_answer = 'nota' then
    if chosen_option is not null then
      raise exception 'an answer in words chooses no option' using errcode = '22023';
    end if;
    if nullif(trim(note), '') is null then
      raise exception 'an answer in words carries them' using errcode = '22023';
    end if;
    if nullif(trim(signed_text), '') is not null then
      raise exception 'an answer in words signs no rule' using errcode = '22023';
    end if;
  elsif chosen_option is not null then
    if not exists (select 1 from jsonb_array_elements(d.options) o where o->>'id' = chosen_option) then
      raise exception 'not one of the options' using errcode = '22023';
    end if;
    chosen_answer := case when chosen_option = d.recommended_option then 'ok' else 'no' end;
    if answer is not null and answer <> chosen_answer then
      raise exception 'ok is the recommended option, no any other' using errcode = '22023';
    end if;
  elsif jsonb_array_length(d.options) > 0 and chosen_answer = 'ok' then
    chosen_option := d.recommended_option;
  end if;

  if chosen_answer is null or chosen_answer not in ('ok', 'no', 'nota') then
    raise exception 'answer must be ok, no or nota' using errcode = '22023';
  end if;
  if d.closed_at is not null then
    raise exception 'decision is closed' using errcode = '22023';
  end if;
  if d.answer is not null then
    raise exception 'decision already answered' using errcode = '22023';
  end if;

  if length(coalesce(note, '')) > 2000 or length(coalesce(signed_text, '')) > 2000 then
    raise exception 'note too long' using errcode = '22001';
  end if;
  if nullif(trim(signed_text), '') is not null and d.kind <> 'regla' then
    raise exception 'only a rule carries signed text' using errcode = '22023';
  end if;
  if d.kind = 'regla' and chosen_answer = 'ok' and nullif(trim(signed_text), '') is null then
    raise exception 'a rule is signed with its text' using errcode = '22023';
  end if;

  select m.display_name into signer
  from public.memberships m
  where m.org_id = d.org_id and m.user_id = auth.uid();

  update public.decisions set
    answer = chosen_answer,
    answer_option = chosen_option,
    answered_by = auth.uid(),
    answered_by_name = signer,
    answered_at = now(),
    answer_note = nullif(trim(note), ''),
    answer_text = case when chosen_answer = 'ok' then nullif(trim(signed_text), '') end,
    answer_source = 'app',
    written_back_at = null
  where id = decision_id
  returning * into d;

  insert into public.answers (org_id, agent_id, source, decision_id, record_id, action, answer, note, answer_text, answered_by, answered_by_name, answered_at)
  values (d.org_id, d.agent_id, 'decision', d.id, d.record_id, coalesce(d.answer_option, d.answer), d.answer, d.answer_note, d.answer_text,
          d.answered_by, d.answered_by_name, d.answered_at);

  return d;
end;
$$;

create or replace function public.unanswer_decision(decision_id uuid)
returns public.decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  given timestamptz;
begin
  select * into d from public.decisions where id = decision_id for update;
  if not found or not public.sees_decision(d, auth.uid()) then
    raise exception 'decision not found' using errcode = 'P0002';
  end if;
  if d.answer is null then
    raise exception 'decision not answered' using errcode = '22023';
  end if;
  if d.answer_source <> 'app' or d.written_back_at is not null or d.closed_at is not null then
    raise exception 'the agent already has the answer' using errcode = '22023';
  end if;
  if d.answered_by is distinct from auth.uid() then
    raise exception 'only who answered can take it back' using errcode = '42501';
  end if;
  given := d.answered_at;

  update public.decisions set
    answer = null,
    answer_option = null,
    answered_by = null,
    answered_by_name = null,
    answered_at = null,
    answer_note = null,
    answer_text = null,
    answer_source = null
  where id = decision_id
  returning * into d;

  update public.answers a set undone_at = now()
  where a.source = 'decision' and a.decision_id = d.id and a.answered_at = given and a.undone_at is null;

  return d;
end;
$$;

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
  if not found or not public.sees_decision(d, auth.uid()) then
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
  if not found or not public.sees_decision(d, auth.uid()) then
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
    join public.memberships ms on ms.org_id = d.org_id and ms.user_id = person.user_id and public.sees_decision(d, person.user_id)
    where d.answer is null and d.closed_at is null
      and (d.due_on is not null
           -- Only an owner answers it: it takes no place of the day from anyone else.
           or (ms.role <> 'owner' and public.owner_signs(d))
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
    join public.memberships ms on ms.org_id = d.org_id and ms.user_id = person.user_id and public.sees_decision(d, person.user_id)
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
    join public.memberships ms on ms.org_id = d.org_id and ms.user_id = person.user_id and public.sees_decision(d, person.user_id)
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

create or replace function public.daily_push_candidates()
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
       where dc.org_id = ms.org_id and dc.answer is null and dc.closed_at is null and public.sees_decision(dc, p.user_id)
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

create or replace function public.queue_due_decisions()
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
      and (d.agent_id is null
           or public.follows_agent(ms.user_id, d.agent_id)
           or (exists (select 1 from public.agents a where a.id = d.agent_id and a.reports_to_agent is not null)
               and public.agent_person(d.agent_id) = ms.user_id))
      and (d.agent_id is null or public.agent_level_for(d.agent_id, ms.user_id) <> 'none')
      and exists (select 1 from public.decisions x where x.id = d.id and public.sees_decision(x, ms.user_id))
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
