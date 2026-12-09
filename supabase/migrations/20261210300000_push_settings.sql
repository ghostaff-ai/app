-- A person chooses which pushes reach them (decision-notifications.md, «Settings», Álvaro 2026-12-10):
-- everything off at once, the daily summary's hour, and per company: the company as a whole, its daily
-- summary, its General chat, and per agent «te ha contestado» and «no ha podido acabar» apart.
-- Everything starts on and an agent added later follows its company: only what is switched off is stored.
-- The check runs where a push is queued, so a push nobody wants is never written.

-- Per person, across their organisations, like device_tokens: no org_id.
create table public.push_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  paused boolean not null default false,
  daily_hour smallint not null default 9 check (daily_hour between 0 and 23),
  updated_at timestamptz not null default now()
);

alter table public.push_preferences enable row level security;

create policy "a person reads their own push preferences"
  on public.push_preferences for select to authenticated
  using (user_id = auth.uid());

-- What a person switched off: 'all' is the whole company; 'daily' and 'general' a company's;
-- 'reply' and 'failed' one agent's.
create table public.push_mutes (
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid references public.agents (id) on delete cascade,
  kind text not null check (kind in ('all', 'daily', 'general', 'reply', 'failed')),
  created_at timestamptz not null default now(),
  constraint push_mutes_scope check ((kind in ('reply', 'failed')) = (agent_id is not null)),
  constraint push_mutes_once unique nulls not distinct (user_id, org_id, agent_id, kind)
);

create index push_mutes_agent on public.push_mutes (agent_id) where agent_id is not null;

alter table public.push_mutes enable row level security;

create policy "a person reads what they switched off, in their organisations"
  on public.push_mutes for select to authenticated
  using (user_id = auth.uid() and public.is_member(org_id));

/** Whether this person wants this push: not paused, the company not off, and this kind (for this agent) not off. */
create function public.wants_push(person uuid, target_org uuid, target_agent uuid, push_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce((select p.paused from public.push_preferences p where p.user_id = person), false)
     and not exists (
       select 1 from public.push_mutes m
       where m.user_id = person and m.org_id = target_org
         and (m.kind = 'all' or (m.kind = push_kind and m.agent_id is not distinct from target_agent))
     );
$$;

revoke execute on function public.wants_push(uuid, uuid, uuid, text) from public, anon, authenticated;

/** The caller switches one of their pushes in one organisation on or off. */
create function public.set_push_switch(target_org uuid, target_agent uuid, push_kind text, turn_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or target_org is null or not public.is_member(target_org) then
    raise exception 'only a member chooses their pushes in an organisation' using errcode = '42501';
  end if;
  if push_kind is null or push_kind not in ('all', 'daily', 'general', 'reply', 'failed') then
    raise exception 'kind must be all, daily, general, reply or failed' using errcode = '22023';
  end if;
  if (push_kind in ('reply', 'failed')) <> (target_agent is not null) then
    raise exception 'reply and failed are an agent''s; the others are the organisation''s' using errcode = '22023';
  end if;
  if turn_on is null then
    raise exception 'say on or off' using errcode = '22023';
  end if;
  if target_agent is not null
     and (not exists (select 1 from public.agents a where a.id = target_agent and a.org_id = target_org)
          or public.agent_level(target_agent) = 'none') then
    raise exception 'not an agent of this organisation you may see' using errcode = '42501';
  end if;

  if turn_on then
    delete from public.push_mutes m
    where m.user_id = auth.uid() and m.org_id = target_org
      and m.agent_id is not distinct from target_agent and m.kind = push_kind;
  else
    insert into public.push_mutes (user_id, org_id, agent_id, kind)
    values (auth.uid(), target_org, target_agent, push_kind)
    on conflict on constraint push_mutes_once do nothing;
  end if;
end;
$$;

revoke execute on function public.set_push_switch(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.set_push_switch(uuid, uuid, text, boolean) to authenticated;

/** The caller pauses every push, or resumes them. */
create function public.set_push_paused(pause boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if pause is null then
    raise exception 'say paused or not' using errcode = '22023';
  end if;
  insert into public.push_preferences (user_id, paused) values (auth.uid(), pause)
  on conflict (user_id) do update set paused = excluded.paused, updated_at = now();
end;
$$;

revoke execute on function public.set_push_paused(boolean) from public, anon;
grant execute on function public.set_push_paused(boolean) to authenticated;

/** The caller's daily summary arrives at this hour, in their phone's time zone. */
create function public.set_daily_push_hour(hour integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if hour is null or hour not between 0 and 23 then
    raise exception 'hour must be 0 to 23' using errcode = '22023';
  end if;
  insert into public.push_preferences (user_id, daily_hour) values (auth.uid(), hour)
  on conflict (user_id) do update set daily_hour = excluded.daily_hour, updated_at = now();
end;
$$;

revoke execute on function public.set_daily_push_hour(integer) from public, anon;
grant execute on function public.set_daily_push_hour(integer) to authenticated;

-- Pushes ------------------------------------------------------------------------------

/** As 20261209100000_agent_drafts.sql's, asking wants_push of each person first. */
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

    if new.state not in ('done', 'failed') or (tg_op = 'UPDATE' and old.state is distinct from 'working') then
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
end;
$$;

-- As 20261126630000_action_cards.sql's, leaving out a company whose daily summary the person switched
-- off, and saying at which hour each person wants it. Its columns change, so it is dropped first; the
-- engine is its only caller and reads its columns by name.
drop function public.daily_push_candidates();

create function public.daily_push_candidates()
returns table (user_id uuid, time_zone text, daily_hour integer, org_id uuid, org_name text, waiting integer)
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
  select p.user_id, p.time_zone, coalesce(pp.daily_hour, 9)::integer, o.id, o.name, w.waiting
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
  where w.waiting > 0
    and public.wants_push(p.user_id, o.id, null, 'daily')
  order by p.user_id, o.name;
$$;

revoke execute on function public.daily_push_candidates() from public, anon, authenticated;
grant execute on function public.daily_push_candidates() to service_role;
