-- An agent answers to a person or to another agent (docs/plans/ongoing/agents-under-agents.md, Álvaro and Jaime
-- 2026-12-17). An agent under another is its helper: what it needs from someone reaches its boss first, who answers
-- in the helper's chat what it can (the engine, bossWakes.ts) and names its person only when a person is needed.
--
-- - agents.reports_to_agent: its boss, or null. At most one of reports_to and reports_to_agent: a helper has no
--   person of its own. Its person is its boss's, worked out (agent_person), never stored twice.
-- - set_agent_reports_to_agent: owners only, an agent of the same organisation that answers in chat, never itself or
--   one of its own helpers (no loops). set_agent_reports_to now also takes an agent back from its boss.
-- - A helper has no default follower (follows_agent reads reports_to): its boss handles it. Its person is still the
--   one it can't be hidden from (set_agent_access), and a decision of its that falls due tells them
--   (queue_due_decisions).
-- - messages.boss_woken_at: a helper's «te necesita» claimed once by the engine's tick, so each wakes its boss once;
--   agents.reports_to_agent_since: only what a helper asks after it was put under its boss wakes it
--   (boss_wakes_due, the tick's list).

alter table public.agents
  add column reports_to_agent uuid references public.agents (id) on delete set null,
  add constraint agents_reports_to_agent_not_itself check (reports_to_agent is distinct from id),
  add constraint agents_reports_to_one check (num_nonnulls(reports_to, reports_to_agent) <= 1),
  add column reports_to_agent_since timestamptz;

create index agents_reports_to_agent on public.agents (reports_to_agent) where reports_to_agent is not null;

alter table public.messages add column boss_woken_at timestamptz;

/** The person at the top of an agent's chain: its own, else its boss's, and so on; null when nobody. */
create function public.agent_person(target_agent uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive chain (id, reports_to, boss, depth) as (
    select a.id, a.reports_to, a.reports_to_agent, 1 from public.agents a where a.id = target_agent
    union all
    select a.id, a.reports_to, a.reports_to_agent, c.depth + 1
    from chain c join public.agents a on a.id = c.boss
    where c.reports_to is null and c.depth < 20
  )
  select c.reports_to from chain c where c.reports_to is not null order by c.depth limit 1;
$$;

revoke execute on function public.agent_person(uuid) from public, anon, authenticated;

/** As 20261212300000_agent_reports_to.sql's, only for an agent with no boss: a helper has no person of its own. */
create or replace function public.agents_default_reports_to()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.reports_to is null and new.reports_to_agent is null and new.created_by is not null
     and exists (select 1 from public.memberships m where m.org_id = new.org_id and m.user_id = new.created_by) then
    new.reports_to := new.created_by;
  end if;
  return new;
end;
$$;

/** An agent that goes leaves its helpers answering to whoever it answered to. */
create function public.agents_pass_on_helpers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.agents
  set reports_to_agent = old.reports_to_agent,
      reports_to = case when old.reports_to_agent is null then old.reports_to end,
      reports_to_agent_since = case when old.reports_to_agent is null then null else now() end
  where reports_to_agent = old.id;
  return old;
end;
$$;

revoke execute on function public.agents_pass_on_helpers() from public, anon, authenticated;

create trigger agents_pass_on_helpers
  before delete on public.agents
  for each row execute function public.agents_pass_on_helpers();

/** An agent becomes another's helper. Owners only; an agent of the same organisation; never a loop. */
create function public.set_agent_reports_to_agent(target_agent uuid, boss uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
begin
  -- Locked, as set_agent_reports_to locks it; the boss too, so two owners at once never close a loop.
  select a.org_id into target_org from public.agents a where a.id = target_agent for update;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner chooses who an agent answers to' using errcode = '42501';
  end if;
  if boss is null or not exists (select 1 from public.agents a where a.id = boss and a.org_id = target_org) then
    raise exception 'that agent is not of this organisation' using errcode = '22023';
  end if;
  if boss = target_agent then
    raise exception 'an agent cannot answer to itself' using errcode = '22023';
  end if;
  -- A job agent answers only through its job: it has no turn in a chat to look after a helper (bossWakes.ts).
  if exists (select 1 from public.agents a where a.id = boss and a.runner = 'ordago_job') then
    raise exception 'a job agent cannot look after another agent' using errcode = '22023';
  end if;
  perform 1 from public.agents a where a.id = boss for update;
  if exists (
    with recursive up (id, depth) as (
      select a.reports_to_agent, 1 from public.agents a where a.id = boss
      union all
      select a.reports_to_agent, u.depth + 1 from up u join public.agents a on a.id = u.id where u.depth < 20
    )
    select 1 from up where id = target_agent
  ) then
    raise exception 'that agent answers to this one: it would be a loop' using errcode = '22023';
  end if;
  update public.agents
  set reports_to_agent = boss, reports_to = null,
      reports_to_agent_since = case when reports_to_agent is distinct from boss then now() else reports_to_agent_since end
  where id = target_agent;
end;
$$;
revoke execute on function public.set_agent_reports_to_agent(uuid, uuid) from public, anon;
grant execute on function public.set_agent_reports_to_agent(uuid, uuid) to authenticated;

/** As 20261212300000_agent_reports_to.sql's, and a person chosen takes the agent back from its boss. */
create or replace function public.set_agent_reports_to(target_agent uuid, person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
begin
  -- Locked, as set_agent_access locks it: two owners at once never leave it answering to someone hidden from it.
  select a.org_id into target_org from public.agents a where a.id = target_agent for update;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner chooses who an agent answers to' using errcode = '42501';
  end if;
  if person is null or not exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = person) then
    raise exception 'that person is not a member of this organisation' using errcode = '22023';
  end if;
  if public.agent_level_for(target_agent, person) = 'none' then
    raise exception 'that person cannot see this agent' using errcode = '22023';
  end if;
  update public.agents set reports_to = person, reports_to_agent = null, reports_to_agent_since = null where id = target_agent;
end;
$$;

/** As 20261212300000_agent_reports_to.sql's, refusing to hide an agent from the person at the top of its chain. */
create or replace function public.set_agent_access(target_agent uuid, member uuid, new_level text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
  member_role text;
begin
  select a.org_id into target_org from public.agents a where a.id = target_agent for update;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner sets who may use an agent' using errcode = '42501';
  end if;
  if new_level is null or new_level not in ('none', 'read', 'talk') then
    raise exception 'level must be none, read or talk' using errcode = '22023';
  end if;
  select m.role into member_role from public.memberships m where m.org_id = target_org and m.user_id = member;
  if not found then
    raise exception 'not a member of this organisation' using errcode = '22023';
  end if;
  if member_role = 'owner' then
    raise exception 'an owner always talks to every agent' using errcode = '22023';
  end if;
  if new_level = 'none' and public.agent_person(target_agent) = member then
    raise exception 'this agent answers to that person: choose someone else first' using errcode = '22023';
  end if;

  insert into public.agent_access (agent_id, user_id, org_id, level, set_by)
  values (target_agent, member, target_org, new_level, auth.uid())
  on conflict (agent_id, user_id)
  do update set level = excluded.level, set_by = excluded.set_by, set_at = now();
end;
$$;

/** As 20261213950000_agent_ping_levels.sql's, and a helper's decision falling due tells the person at its top. */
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

/**
 * The tick's list (apps/engine/src/bossWakes.ts): what helpers asked of a person in their own chat since they were put
 * under their boss, not yet claimed, oldest first; with the boss, the person at the top and their name there, the
 * helper's words, and how many times that boss was woken in that chat in the last day.
 */
create function public.boss_wakes_due(max_rows integer)
returns table (message_id uuid, thread_id uuid, org_id uuid, helper_id uuid, helper_name text, boss_id uuid,
               person uuid, person_name text, said text, recent_wakes integer)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.thread_id, m.org_id, h.id, h.name, h.reports_to_agent,
         public.agent_person(h.id),
         (select ms.display_name from public.memberships ms where ms.org_id = m.org_id and ms.user_id = public.agent_person(h.id)),
         coalesce((select string_agg(p->>'text', E'\n' order by i) from jsonb_array_elements(m.parts) with ordinality as x(p, i)
                   where p->>'type' = 'text'), ''),
         (select count(*)::integer from public.messages w
          where w.thread_id = m.thread_id and w.boss_woken_at > now() - interval '1 day')
  from public.messages m
  join public.threads t on t.id = m.thread_id and t.kind = 'agent'
  join public.agents h on h.id = t.agent_id
  where m.author_kind = 'agent' and m.author_agent = t.agent_id
    and m.state = 'done' and m.ping = 'te_necesita' and m.stopped_at is null
    and m.boss_woken_at is null
    and h.reports_to_agent is not null
    and m.created_at >= h.reports_to_agent_since
  order by m.created_at
  limit max_rows;
$$;

revoke execute on function public.boss_wakes_due(integer) from public, anon, authenticated;
grant execute on function public.boss_wakes_due(integer) to service_role;
