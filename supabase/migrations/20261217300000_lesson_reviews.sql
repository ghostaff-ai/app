-- A person's correction becomes a lesson the agent keeps (docs/plans/ongoing/learning-from-finished-work.md, slice 1,
-- Álvaro 2026-12-16): an answer to an agent's decision or tray item that carries the person's own words may become one
-- line of that agent's `lecciones.md`. Here, which answers are reviewed, when, and how many; the review is the
-- engine's (apps/engine/src/lessons.ts).
--
-- - lesson_reviews: one row per answer, ever, so the same correction is never reviewed twice. Ids, states and times,
--   never a word of what was said or learnt.
-- - queue_lesson_reviews, claim_lesson_reviews, finish_lesson_review: the engine's only. The caps and the rest live in
--   the claim, under a lock of the organisation, so two ticks at once cannot pass them.
-- - ai_usage.source also takes `review`, so what reviews cost can be told apart.

alter table public.ai_usage drop constraint ai_usage_source_check;
alter table public.ai_usage add constraint ai_usage_source_check check (source in ('chat', 'run', 'review'));

create table public.lesson_reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid not null,
  -- Whose words they are.
  person_id uuid not null references auth.users (id) on delete cascade,
  answer_id uuid not null unique references public.answers (id) on delete cascade,
  -- kept: a lesson was saved. nothing: there was none to keep. full: there was one and the list had no room.
  -- noted: the agent had already written in its memory. dropped: taken back, too old or not usable. The last two spent no turn.
  state text not null default 'waiting' check (state in ('waiting', 'reviewing', 'kept', 'nothing', 'full', 'noted', 'dropped', 'failed')),
  -- One person's answers are reviewed together: the same id on all of them.
  review_id uuid,
  tries integer not null default 0 check (tries >= 0),
  -- When its review was first taken: the day it counts for.
  claimed_at timestamptz,
  -- Until when the engine that took it has it; past it, another takes it again.
  leased_until timestamptz,
  finished_at timestamptz,
  -- On the review that closed a run of five with nothing to keep: the agent has no reviews until then.
  rests_until timestamptz,
  commit_sha text check (commit_sha ~ '^[0-9a-f]{40,64}$'),
  created_at timestamptz not null default now(),
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade,
  constraint lesson_reviews_taken check (state <> 'reviewing' or (review_id is not null and claimed_at is not null and leased_until is not null))
);

create index lesson_reviews_agent on public.lesson_reviews (agent_id, finished_at);
create index lesson_reviews_org_day on public.lesson_reviews (org_id, claimed_at);
create index lesson_reviews_person on public.lesson_reviews (person_id);
create index lesson_reviews_review on public.lesson_reviews (review_id);
create index lesson_reviews_open on public.lesson_reviews (agent_id) where state in ('waiting', 'reviewing');

-- Bookkeeping of the engine's: people read the lesson in the agent's memory and in its chat.
alter table public.lesson_reviews enable row level security;
revoke all on public.lesson_reviews from anon, authenticated;

-- What queue_lesson_reviews looks for on every tick.
create index answers_with_words on public.answers (answered_at) where note is not null;

/**
 * On the tick: drops what is too old or was taken back, queues the answers of the last three days that carry a person's
 * words, and returns the agents that may have something to review, the longest waiting first. `only_orgs`: ids or
 * slugs; null for every organisation.
 *
 * Not queued: an answer to a rule or an open question, or to a decision no longer there to tell; one from somebody who
 * left; one to an agent that runs as Órdago's job, has no folder in the record, or that some member may not see (other
 * agents read any agent's memory through the record).
 */
create function public.queue_lesson_reviews(only_orgs text[] default null)
returns table (org_id uuid, agent_id uuid, model text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.lesson_reviews r set state = 'dropped', finished_at = now()
  from public.answers a
  where a.id = r.answer_id
    and (r.state = 'waiting' or (r.state = 'reviewing' and r.leased_until < now()))
    and (a.answered_at < now() - interval '3 days' or a.undone_at is not null);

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
  join public.answers a on a.id = r.answer_id
  join public.agents g on g.id = r.agent_id
  join public.organizations o on o.id = r.org_id
  where (only_orgs is null or o.slug = any (only_orgs) or o.id::text = any (only_orgs))
    and ((r.state = 'waiting' and a.answered_at <= now() - interval '30 minutes')
         or (r.state = 'reviewing' and r.leased_until < now()))
  group by r.org_id, r.agent_id, g.model
  order by min(a.answered_at);
end;
$$;

/**
 * Takes one review of this agent: one person's waiting answers, together, or a review whose engine died. One row per
 * answer, with the person's words and what they answered to by its class alone: never the decision's question or
 * context, which may carry a mail or a web page. Nothing when there is none to take now:
 *   - a reply or a run of the agent is going, or another of its reviews is;
 *   - the person is still answering (their last answer is under 30 minutes old), for three hours at most;
 *   - it had 3 reviews today, or the organisation 20 (Madrid's day; those that spent no turn don't count);
 *   - it rests, after five in a row with nothing to keep.
 */
create function public.claim_lesson_reviews(target_agent uuid)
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
    join public.answers a on a.id = r.answer_id and a.undone_at is null
    join public.memberships m on m.org_id = r.org_id and m.user_id = r.person_id
    where r.agent_id = g.id and r.state = 'waiting'
    group by r.person_id
    having max(a.answered_at) <= now() - interval '30 minutes' or min(a.answered_at) <= now() - interval '3 hours'
    order by min(a.answered_at)
    limit 1;
    if who is null then
      return;
    end if;

    taken := gen_random_uuid();
    update public.lesson_reviews r set
      state = 'reviewing', review_id = taken, claimed_at = now(), leased_until = now()
    from public.answers a
    where a.id = r.answer_id and a.undone_at is null and a.answered_at <= now() - interval '30 minutes'
      and r.agent_id = g.id and r.person_id = who and r.state = 'waiting';
  end if;

  update public.lesson_reviews r set tries = r.tries + 1, leased_until = now() + interval '15 minutes'
  where r.review_id = taken;

  return query
  select r.review_id, r.org_id, r.agent_id, g.name, g.slug, g.model,
         coalesce(a.answered_by_name, m.display_name), r.tries,
         a.id, a.source, d.kind, a.tray,
         case
           when a.source = 'decision' then a.answer
           -- A tray's first action is the yes, by the file's format (as autonomy_streaks reads it).
           when t.id is not null then case when a.action = t.actions -> 0 ->> 'id' then 'ok' else 'no' end
         end,
         a.note, a.answered_at
  from public.lesson_reviews r
  join public.answers a on a.id = r.answer_id
  left join public.memberships m on m.org_id = r.org_id and m.user_id = r.person_id
  left join public.decisions d on d.id = a.decision_id
  left join public.trays t on a.source = 'tray' and t.agent_id = r.agent_id and t.name = a.tray
  where r.review_id = taken
  order by a.answered_at;
end;
$$;

/**
 * Closes a review the engine took; false when it was not open. The fifth in a row with nothing to keep since the agent
 * last rested sends it to rest for 7 days.
 */
create function public.finish_lesson_review(target_review uuid, outcome text, with_commit text default null)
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
  update public.lesson_reviews r set state = outcome, commit_sha = with_commit, finished_at = now()
  where r.review_id = target_review and r.state = 'reviewing'
  returning r.agent_id into whose;
  if whose is null then
    return false;
  end if;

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

revoke execute on function public.queue_lesson_reviews(text[]) from public, anon, authenticated;
revoke execute on function public.claim_lesson_reviews(uuid) from public, anon, authenticated;
revoke execute on function public.finish_lesson_review(uuid, text, text) from public, anon, authenticated;
grant execute on function public.queue_lesson_reviews(text[]) to service_role;
grant execute on function public.claim_lesson_reviews(uuid) to service_role;
grant execute on function public.finish_lesson_review(uuid, text, text) to service_role;
