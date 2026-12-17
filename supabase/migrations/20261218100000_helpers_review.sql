-- What the review of 20261218000000_agents_under_agents.sql found (docs/plans/ongoing/agents-under-agents.md):
--
-- 1. Deleting a boss and its helper in one statement (an organisation that goes, every agent of one) failed: the
--    row trigger moved a helper that was going too. Helpers are now passed on once per statement, after it, only
--    those that stay; the link to the boss is checked at commit.
-- 2. A helper's ask must reach someone: an agent goes under a boss only if the person at the top can talk in it and
--    in every helper below, whoever writes (agents_chain_guard), and no change of person or access may leave a
--    helper's top person unable to. An ask the boss gets no turn on, whose boss turn failed, or still waiting when
--    its helper moves goes to the person at the top, or to the owners when that person cannot answer in it
--    (tell_helper_ask).
-- 3. No loop, whoever writes: one lock per organisation for every change of who answers to whom, and a loop check
--    with no depth limit, in a trigger every writer goes through.
-- 4. A boss is always of its helper's organisation, at the table: (reports_to_agent, org_id) → agents (id, org_id).
-- 5. reports_to_agent_since follows reports_to_agent whoever writes it (a service-role PATCH too), and a boss set
--    takes the agent's person away.
-- 6. A boss's «te necesita» in its helper's chat reaches the person at the top (messages_notify), not only an exact
--    @name.
-- 7. Past the day's wakes a helper's ask goes to the person with no boss turn; only real wakes count
--    (messages.boss_wake).
-- 8. A helper's «te necesita» answering a person already reached that person: it wakes no boss.
-- And the main agent never goes under another agent. Known gaps, covered by the owners at run time: removing a member,
-- or an owner becoming a member, can still leave a helper's top unable to talk in it; and an owner's call racing a
-- direct write on the same agent may deadlock, which Postgres aborts cleanly.

-- One lock per organisation for who answers to whom -------------------------------------------------------------

/** Serialises every change of who answers to whom in one organisation, until the transaction ends. */
create function public.lock_agent_chains(target_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('agents.chain:' || target_org::text, 0));
$$;
revoke execute on function public.lock_agent_chains(uuid) from public, anon, authenticated;

-- The table ---------------------------------------------------------------------------------------------------------

alter table public.agents drop constraint agents_reports_to_agent_fkey;
-- agents_id_org, (id, org_id), already exists. Checked at commit: an agent that goes leaves helpers pointing at it until agents_pass_on_helpers, after the
-- statement, passes them on.
alter table public.agents add constraint agents_reports_to_agent_same_org
  foreign key (reports_to_agent, org_id) references public.agents (id, org_id) deferrable initially deferred;

/** The person at the top of an agent's chain: its own, else its boss's, and so on; null when nobody or a loop. */
create or replace function public.agent_person(target_agent uuid)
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
    where c.reports_to is null
  ) cycle id set looped using path
  select c.reports_to from chain c where c.reports_to is not null and not c.looped order by c.depth limit 1;
$$;
revoke execute on function public.agent_person(uuid) from public, anon, authenticated;

/**
 * Who answers to whom, whoever writes it: a boss set takes the agent's person away and starts its since; a person
 * set takes it from its boss. Never a loop (no depth limit), never the main agent under another, never under a job
 * agent; and the person at the top must be able to talk in the agent and in every helper below it. Helpers passed on after a
 * delete (agents_pass_on_helpers, a trigger) skip the last check: the delete must not fail, and their asks go to the
 * owners when the new top cannot answer them.
 */
create function public.agents_chain_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  top uuid;
  level text;
begin
  if tg_op = 'UPDATE' then
    if new.reports_to_agent is distinct from old.reports_to_agent then
      if new.reports_to_agent is not null and new.reports_to is not distinct from old.reports_to then
        new.reports_to := null;
      end if;
      new.reports_to_agent_since := case when new.reports_to_agent is null then null else now() end;
    elsif new.reports_to is not null and new.reports_to is distinct from old.reports_to then
      new.reports_to_agent := null;
      new.reports_to_agent_since := null;
    else
      return new;
    end if;
  elsif new.reports_to_agent is not null then
    new.reports_to_agent_since := coalesce(new.reports_to_agent_since, now());
  end if;

  -- Both at once, itself, or a boss of another organisation: left to agents_reports_to_one,
  -- agents_reports_to_agent_not_itself and agents_reports_to_agent_same_org, which say so.
  if new.reports_to_agent is not null and (new.reports_to is not null or new.reports_to_agent = new.id
     or not exists (select 1 from public.agents a where a.id = new.reports_to_agent and a.org_id = new.org_id)) then
    return new;
  end if;
  if new.reports_to_agent is null then
    -- A new person: every helper below must still reach them.
    if tg_op = 'UPDATE' and new.reports_to is not null and pg_trigger_depth() = 1
       and not public.helpers_reach(new.id, new.reports_to) then
      raise exception 'that person cannot talk in an agent under this one: let them first' using errcode = '22023';
    end if;
    return new;
  end if;
  perform public.lock_agent_chains(new.org_id);
  if new.is_main then
    raise exception 'the main agent answers to a person' using errcode = '22023';
  end if;
  if exists (select 1 from public.agents a where a.id = new.reports_to_agent and a.runner = 'ordago_job') then
    raise exception 'a job agent cannot look after another agent' using errcode = '22023';
  end if;
  if exists (
    with recursive up (id) as (
      select new.reports_to_agent
      union
      select a.reports_to_agent from up u join public.agents a on a.id = u.id where a.reports_to_agent is not null
    )
    select 1 from up where id = new.id
  ) then
    raise exception 'that agent answers to this one: it would be a loop' using errcode = '22023';
  end if;
  if pg_trigger_depth() = 1 then
    top := public.agent_person(new.reports_to_agent);
    if top is null then
      raise exception 'that agent answers to nobody: choose its person first' using errcode = '22023';
    end if;
    -- A new row is not in the table yet: its level is the owner's, or what members get.
    level := case when tg_op = 'INSERT'
      then (select case when m.role = 'owner' then 'talk' else new.member_default end
            from public.memberships m where m.org_id = new.org_id and m.user_id = top)
      else public.agent_level_for(new.id, top) end;
    if level is distinct from 'talk' or not public.helpers_reach(new.id, top) then
      raise exception 'the person at the top cannot talk in this agent: let them first' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.agents_chain_guard() from public, anon, authenticated;

create trigger agents_chain_guard
  before insert or update of reports_to, reports_to_agent on public.agents
  for each row execute function public.agents_chain_guard();

-- Passing helpers on, once per statement ---------------------------------------------------------------------------

drop trigger agents_pass_on_helpers on public.agents;
drop function public.agents_pass_on_helpers();

/**
 * After a statement that deleted agents: each agent that stays and answered to one that went answers to the first
 * line above it that stays, that agent's boss or person. Agents that went in the same statement, an organisation's
 * all at once, are not touched.
 */
create function public.agents_pass_on_helpers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  h record;
  boss uuid;
  person uuid;
  steps integer;
begin
  for h in
    select a.id, a.reports_to_agent from public.agents a where a.reports_to_agent in (select g.id from gone g)
  loop
    boss := h.reports_to_agent;
    person := null;
    steps := 0;
    while boss is not null and exists (select 1 from gone g where g.id = boss) and steps < 10000 loop
      select g.reports_to_agent, g.reports_to into boss, person from gone g where g.id = boss;
      steps := steps + 1;
    end loop;
    update public.agents
    set reports_to_agent = boss, reports_to = case when boss is null then person end
    where id = h.id;
  end loop;
  return null;
end;
$$;
revoke execute on function public.agents_pass_on_helpers() from public, anon, authenticated;

create trigger agents_pass_on_helpers
  after delete on public.agents
  referencing old table as gone
  for each statement execute function public.agents_pass_on_helpers();

-- Owners' functions ------------------------------------------------------------------------------------------------

/** Whether every helper under this agent (all levels) lets that person talk in it. */
create function public.helpers_reach(target_agent uuid, person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with recursive down (id) as (
    select a.id from public.agents a where a.reports_to_agent = target_agent
    union
    select a.id from down d join public.agents a on a.reports_to_agent = d.id
  )
  select not exists (select 1 from down d where public.agent_level_for(d.id, person) <> 'talk');
$$;
revoke execute on function public.helpers_reach(uuid, uuid) from public, anon, authenticated;

/** As 20261218000000_agents_under_agents.sql's, under the lock; agents_chain_guard checks the person at the top. */
create or replace function public.set_agent_reports_to_agent(target_agent uuid, boss uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
begin
  select a.org_id into target_org from public.agents a where a.id = target_agent;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner chooses who an agent answers to' using errcode = '42501';
  end if;
  perform public.lock_agent_chains(target_org);
  perform 1 from public.agents a where a.id = target_agent for update;
  if boss is null or not exists (select 1 from public.agents a where a.id = boss and a.org_id = target_org) then
    raise exception 'that agent is not of this organisation' using errcode = '22023';
  end if;
  if boss = target_agent then
    raise exception 'an agent cannot answer to itself' using errcode = '22023';
  end if;
  if exists (select 1 from public.agents a where a.id = boss and a.runner = 'ordago_job') then
    raise exception 'a job agent cannot look after another agent' using errcode = '22023';
  end if;
  -- agents_chain_guard refuses a loop, the main agent, and a top who cannot talk in it or a helper below; and starts
  -- its since.
  update public.agents set reports_to_agent = boss, reports_to = null where id = target_agent;
end;
$$;

/** As 20261218000000_agents_under_agents.sql's, under the lock; agents_chain_guard checks the helpers below. */
create or replace function public.set_agent_reports_to(target_agent uuid, person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
begin
  select a.org_id into target_org from public.agents a where a.id = target_agent;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner chooses who an agent answers to' using errcode = '42501';
  end if;
  perform public.lock_agent_chains(target_org);
  perform 1 from public.agents a where a.id = target_agent for update;
  if person is null or not exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = person) then
    raise exception 'that person is not a member of this organisation' using errcode = '22023';
  end if;
  if public.agent_level_for(target_agent, person) = 'none' then
    raise exception 'that person cannot see this agent' using errcode = '22023';
  end if;
  -- agents_chain_guard: every helper below must reach the new person.
  update public.agents set reports_to = person, reports_to_agent = null, reports_to_agent_since = null where id = target_agent;
end;
$$;

/** As 20261218000000_agents_under_agents.sql's, and the person at a helper's top keeps talking in it. */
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
  select a.org_id into target_org from public.agents a where a.id = target_agent;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner sets who may use an agent' using errcode = '42501';
  end if;
  perform public.lock_agent_chains(target_org);
  perform 1 from public.agents a where a.id = target_agent for update;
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
  if new_level <> 'talk' and public.agent_person(target_agent) = member
     and exists (select 1 from public.agents a where a.id = target_agent and a.reports_to_agent is not null) then
    raise exception 'this agent''s asks reach that person: they must be able to answer in it' using errcode = '22023';
  end if;

  insert into public.agent_access (agent_id, user_id, org_id, level, set_by)
  values (target_agent, member, target_org, new_level, auth.uid())
  on conflict (agent_id, user_id)
  do update set level = excluded.level, set_by = excluded.set_by, set_at = now();
end;
$$;

-- The engine's tick ----------------------------------------------------------------------------------------------

-- How a helper's ask was handled: its boss got a turn, or it went straight to the person at the top, or to the
-- owners when that person could not answer in it.
alter table public.messages add column boss_wake text check (boss_wake in ('boss', 'person', 'owners'));
-- Every ask claimed before this column gave its boss a turn.
update public.messages set boss_wake = 'boss' where boss_woken_at is not null and boss_wake is null;

/**
 * As 20261218000000_agents_under_agents.sql's, without the asks that answer a person (they already reached them),
 * and counting only the asks that gave the boss a turn.
 */
create or replace function public.boss_wakes_due(max_rows integer)
returns table (message_id uuid, thread_id uuid, org_id uuid, helper_id uuid, helper_name text, boss_id uuid,
               person uuid, person_name text, said text, recent_wakes integer)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.thread_id, m.org_id, h.id, h.name, h.reports_to_agent, top.person,
         (select ms.display_name from public.memberships ms where ms.org_id = m.org_id and ms.user_id = top.person),
         coalesce((select string_agg(p->>'text', E'\n' order by i) from jsonb_array_elements(m.parts) with ordinality as x(p, i)
                   where p->>'type' = 'text'), ''),
         (select count(*)::integer from public.messages w
          where w.thread_id = m.thread_id and w.boss_wake = 'boss' and w.boss_woken_at > now() - interval '1 day')
  from public.messages m
  join public.threads t on t.id = m.thread_id and t.kind = 'agent'
  join public.agents h on h.id = t.agent_id
  cross join lateral (select public.agent_person(h.id) as person) top
  where m.author_kind = 'agent' and m.author_agent = t.agent_id
    and m.state = 'done' and m.ping = 'te_necesita' and m.stopped_at is null
    and m.boss_woken_at is null
    and h.reports_to_agent is not null
    and m.created_at >= h.reports_to_agent_since
    and not exists (select 1 from public.messages q where q.id = m.reply_to and q.author_kind = 'person')
  order by m.created_at
  limit max_rows;
$$;
revoke execute on function public.boss_wakes_due(integer) from public, anon, authenticated;
grant execute on function public.boss_wakes_due(integer) to service_role;

/**
 * Tells a claimed helper's ask to the person at the top, or to the organisation's owners when `to_owners` or when
 * nobody at the top can answer in it, and records which (messages.boss_wake). Returns how many were told.
 */
create function public.tell_helper_ask(target_message uuid, to_owners boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.messages;
  helper uuid;
  helper_name text;
  top uuid;
  owners boolean;
  told integer;
begin
  select * into m from public.messages x where x.id = target_message;
  select t.agent_id, a.name into helper, helper_name
  from public.threads t join public.agents a on a.id = t.agent_id where t.id = m.thread_id;
  top := public.agent_person(helper);
  owners := to_owners or top is null or public.agent_level_for(helper, top) <> 'talk';
  update public.messages x set boss_wake = case when owners then 'owners' else 'person' end where x.id = m.id;

  insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id, send_after)
  select ms.user_id, m.org_id, 'reply', m.thread_id, m.id, helper_name, 'Te necesita',
         jsonb_build_object('kind', 'reply', 'orgId', m.org_id, 'route', '/chat/' || helper),
         m.thread_id::text,
         public.push_hold_until(ms.user_id)
  from public.memberships ms
  where ms.org_id = m.org_id
    and case when owners then ms.role = 'owner' else ms.user_id = top end
    and exists (select 1 from public.device_tokens d where d.user_id = ms.user_id)
    and public.wants_push(ms.user_id, m.org_id, helper, 'reply')
  on conflict do nothing;
  get diagnostics told = row_count;
  return told;
end;
$$;
revoke execute on function public.tell_helper_ask(uuid, boolean) from public, anon, authenticated;

/**
 * A helper's ask that gets no boss turn, claimed and told in one go (tell_helper_ask). Returns how many were told,
 * or null when the ask was already claimed (another tick got there first).
 */
create function public.hand_helper_ask(target_message uuid, to_owners boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.messages x set boss_woken_at = now() where x.id = target_message and x.boss_woken_at is null;
  if not found then
    return null;
  end if;
  return public.tell_helper_ask(target_message, to_owners);
end;
$$;
revoke execute on function public.hand_helper_ask(uuid, boolean) from public, anon, authenticated;
grant execute on function public.hand_helper_ask(uuid, boolean) to service_role;

/** When a helper leaves its boss (another boss, a person, or passed on after a delete): what it asked that its boss
 * never took goes to the person at the top now. */
create function public.agents_hand_over_asks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.hand_helper_ask(m.id, false)
  from public.messages m
  join public.threads t on t.id = m.thread_id and t.kind = 'agent' and t.agent_id = new.id
  where m.author_kind = 'agent' and m.author_agent = new.id
    and m.state = 'done' and m.ping = 'te_necesita' and m.stopped_at is null
    and m.boss_woken_at is null
    and m.created_at >= old.reports_to_agent_since
    and not exists (select 1 from public.messages q where q.id = m.reply_to and q.author_kind = 'person');
  return null;
end;
$$;
revoke execute on function public.agents_hand_over_asks() from public, anon, authenticated;

create trigger agents_hand_over_asks
  after update of reports_to, reports_to_agent on public.agents
  for each row
  when (old.reports_to_agent is not null and old.reports_to_agent is distinct from new.reports_to_agent)
  execute function public.agents_hand_over_asks();

-- Who is told ------------------------------------------------------------------------------------------------------

/**
 * As 20261214200000_agent_avisos.sql's, and a boss's «te necesita» in its helper's chat tells the person at the top;
 * a boss's turn there that failed hands the ask to them.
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
  av public.agent_avisos;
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

  -- A boss's turn on its helper's ask that failed: the ask goes to the person at the top, as if it had had none.
  if new.state = 'failed' and new.author_agent is distinct from t.agent_id then
    perform public.tell_helper_ask(q.id, false)
    from public.messages q
    where q.id = new.reply_to and q.thread_id = t.id and q.author_agent = t.agent_id and q.boss_wake = 'boss';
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

  -- An aviso: its fixed label, never the agent's words, to whoever wants it among its followers, its creator, whoever
  -- asked and whoever it @mentions; sent at once, night or not, since a person asked for it. Whoever asked or was
  -- named but switched the aviso off still hears «Te ha contestado». One push per person: it replaces the level's.
  if new.ping = 'aviso' and new.aviso_id is not null then
    select * into av from public.agent_avisos v where v.id = new.aviso_id;
    if found then
      insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id)
      select m.user_id, t.org_id, 'reply', t.id, new.id, new.author_name,
             case when public.wants_aviso(m.user_id, av.id) then av.label else 'Te ha contestado' end,
             jsonb_build_object('kind', 'reply', 'orgId', t.org_id, 'route', route),
             t.id::text
      from public.memberships m
      where m.org_id = t.org_id
        and public.thread_level_for(t.id, m.user_id) <> 'none'
        and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
        and ((public.wants_aviso(m.user_id, av.id)
              and (m.user_id = av.created_by or m.user_id = asker
                   or public.mentions_member(new.parts, t.org_id, m.user_id)
                   or public.follows_agent(m.user_id, t.agent_id)))
             or ((m.user_id = asker or public.mentions_member(new.parts, t.org_id, m.user_id))
                 and public.wants_push(m.user_id, t.org_id, t.agent_id, 'reply')))
      on conflict do nothing;
      return null;
    end if;
  end if;

  -- An aviso whose row is gone is an answer to whoever asked.
  if new.ping not in ('contesta', 'te_necesita') and not (new.ping = 'aviso' and asker is not null) then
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
         or (new.ping = 'te_necesita' and public.follows_agent(m.user_id, t.agent_id))
         -- A boss handing its helper's ask to a person, in the helper's chat: the person at the top hears it,
         -- whether or not the boss wrote their exact @name.
         or (new.ping = 'te_necesita' and new.author_agent is distinct from t.agent_id
             and new.author_agent = (select h.reports_to_agent from public.agents h where h.id = t.agent_id)
             and m.user_id = public.agent_person(t.agent_id)))
    and public.thread_level_for(t.id, m.user_id) <> 'none'
    and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
    and public.wants_push(m.user_id, t.org_id, t.agent_id, 'reply')
  on conflict do nothing;
  return null;
end;
$$;
