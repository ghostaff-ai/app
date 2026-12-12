-- Who each agent answers to (docs/plans/ongoing/agent-sheet.md, Álvaro 2026-12-12): one person per
-- agent, a member of its organisation, who gets everything the agent says in its chat (its reports,
-- its questions, what failed) whether or not they ever opened that chat. Anyone else with access still
-- reads and answers there; this only says whose it is.
--
-- - agents.reports_to: that person. Whoever creates an agent by default (the trigger below covers every
--   way one is made: create_agent, a draft started, the main agent hired with a new organisation, and
--   our CLI). Null only when that person left; then nobody is told until an owner picks someone.
-- - set_agent_reports_to: owners only, and only someone who may see the agent. The main agent proposes
--   it with settings_agent_reports_to (rule 6, settings.ts).
-- - messages_notify: the agent's messages reach its person too, as if they followed its chat.

alter table public.agents add column reports_to uuid references auth.users (id) on delete set null;

/** A new agent answers to whoever made it, when that person is a member of its organisation. */
create function public.agents_default_reports_to()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.reports_to is null and new.created_by is not null
     and exists (select 1 from public.memberships m where m.org_id = new.org_id and m.user_id = new.created_by) then
    new.reports_to := new.created_by;
  end if;
  return new;
end;
$$;

revoke execute on function public.agents_default_reports_to() from public, anon, authenticated;

create trigger agents_default_reports_to
  before insert on public.agents
  for each row execute function public.agents_default_reports_to();

-- The agents that exist: whoever made them if still a member, else the organisation's first owner.
update public.agents a
set reports_to = coalesce(
  (select m.user_id from public.memberships m where m.org_id = a.org_id and m.user_id = a.created_by),
  (select m.user_id from public.memberships m where m.org_id = a.org_id and m.role = 'owner' order by m.created_at, m.user_id limit 1)
);

/** Someone who leaves an organisation stops being anyone's there. */
create function public.memberships_clear_reports_to()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.agents set reports_to = null where org_id = old.org_id and reports_to = old.user_id;
  return old;
end;
$$;

revoke execute on function public.memberships_clear_reports_to() from public, anon, authenticated;

create trigger memberships_clear_reports_to
  after delete on public.memberships
  for each row execute function public.memberships_clear_reports_to();

/** Who an agent answers to. Owners only; the person must be a member who may see the agent. */
create function public.set_agent_reports_to(target_agent uuid, person uuid)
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
  update public.agents set reports_to = person where id = target_agent;
end;
$$;

revoke execute on function public.set_agent_reports_to(uuid, uuid) from public, anon;
grant execute on function public.set_agent_reports_to(uuid, uuid) to authenticated;

/** As 20261118000000_team_chat.sql's, refusing to hide an agent from the person it answers to. */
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
  if new_level = 'none' and exists (select 1 from public.agents a where a.id = target_agent and a.reports_to = member) then
    raise exception 'this agent answers to that person: choose someone else first' using errcode = '22023';
  end if;

  insert into public.agent_access (agent_id, user_id, org_id, level, set_by)
  values (target_agent, member, target_org, new_level, auth.uid())
  on conflict (agent_id, user_id)
  do update set level = excluded.level, set_by = excluded.set_by, set_at = now();
end;
$$;

-- Pushes ------------------------------------------------------------------------------

/** As 20261210300000_push_settings.sql's, telling the agent's own person too. */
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
  owner_of uuid;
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
  -- Only in the agent's own chat: a draft's conversation is the owners' who build it.
  owner_of := case when t.kind = 'draft' then null else (select a.reports_to from public.agents a where a.id = t.agent_id) end;

  insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id)
  select m.user_id, t.org_id, 'reply', t.id, new.id, new.author_name,
         case new.state when 'done' then 'Te ha contestado' else 'No ha podido acabar' end,
         jsonb_build_object('kind', 'reply', 'orgId', t.org_id, 'route', route),
         t.id::text
  from public.memberships m
  where m.org_id = t.org_id
    and (m.user_id = owner_of or public.follows_thread(t.id, m.user_id))
    and public.thread_level_for(t.id, m.user_id) <> 'none'
    and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
    and public.wants_push(m.user_id, t.org_id, t.agent_id, case new.state when 'done' then 'reply' else 'failed' end)
  on conflict do nothing;
  return null;
end;
$$;
