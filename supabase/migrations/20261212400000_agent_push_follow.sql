-- Whose agents tell you what they say (agent-sheet.md, Álvaro 2026-12-12): by default only the agents that
-- answer to you; any other you switch on yourself, from its sheet, and yours you may switch off.
--
-- - push_follows: each person's own choice for one agent, stored only once they choose; with none, it
--   follows who the agent answers to (agents.reports_to), so a new person in that role starts hearing it.
-- - follows_agent: that choice, or answering for it.
-- - set_agent_follow: the person switches it, for an agent they may see.
-- - messages_notify: an agent's chat no longer tells everyone who once opened it or wrote in it. It tells
--   whoever follows the agent, whoever asked what it is answering, and whoever it @mentions.

create table public.push_follows (
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  follows boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, agent_id)
);

create index push_follows_agent on public.push_follows (agent_id);

alter table public.push_follows enable row level security;

create policy "a person reads which agents they follow, in their organisations"
  on public.push_follows for select to authenticated
  using (user_id = auth.uid() and public.is_member(org_id));

/** Whether this person hears this agent: what they chose, else whether it answers to them. */
create function public.follows_agent(person uuid, target_agent uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select f.follows from public.push_follows f where f.user_id = person and f.agent_id = target_agent),
    (select a.reports_to = person from public.agents a where a.id = target_agent),
    false
  );
$$;

revoke execute on function public.follows_agent(uuid, uuid) from public, anon, authenticated;

/** The caller hears an agent they may see, or stops hearing it. */
create function public.set_agent_follow(target_agent uuid, turn_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
begin
  select a.org_id into target_org from public.agents a where a.id = target_agent;
  if auth.uid() is null or not found or not public.is_member(target_org) or public.agent_level(target_agent) = 'none' then
    raise exception 'not an agent of yours to hear' using errcode = '42501';
  end if;
  if turn_on is null then
    raise exception 'say on or off' using errcode = '22023';
  end if;
  insert into public.push_follows (user_id, org_id, agent_id, follows)
  values (auth.uid(), target_org, target_agent, turn_on)
  on conflict (user_id, agent_id) do update set follows = excluded.follows, updated_at = now();
end;
$$;

revoke execute on function public.set_agent_follow(uuid, boolean) from public, anon;
grant execute on function public.set_agent_follow(uuid, boolean) to authenticated;

/** Whether this message's text @mentions this member by their name in the organisation. */
create function public.mentions_member(parts jsonb, target_org uuid, member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships me, jsonb_array_elements(coalesce(parts, '[]'::jsonb)) p
    where me.org_id = target_org and me.user_id = member
      and nullif(trim(me.display_name), '') is not null
      and p->>'type' = 'text'
      -- «@Ana» but not «@Anabel», as follows_thread reads it.
      and p->>'text' ~* ('@' || regexp_replace(me.display_name, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '($|[^[:alnum:]_])')
  );
$$;

revoke execute on function public.mentions_member(jsonb, uuid, uuid) from public, anon, authenticated;

/** As 20261212300000_agent_reports_to.sql's, an agent's chat telling only who follows it, asked or is named. */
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
  select q.author_user into asker from public.messages q where q.id = new.reply_to and q.author_kind = 'person';

  insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id)
  select m.user_id, t.org_id, 'reply', t.id, new.id, new.author_name,
         case new.state when 'done' then 'Te ha contestado' else 'No ha podido acabar' end,
         jsonb_build_object('kind', 'reply', 'orgId', t.org_id, 'route', route),
         t.id::text
  from public.memberships m
  where m.org_id = t.org_id
    and case
      -- A draft's conversation is the owners' who build it, as before.
      when t.kind = 'draft' then public.follows_thread(t.id, m.user_id)
      else m.user_id = asker
        or public.follows_agent(m.user_id, t.agent_id)
        or public.mentions_member(new.parts, t.org_id, m.user_id)
    end
    and public.thread_level_for(t.id, m.user_id) <> 'none'
    and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
    and public.wants_push(m.user_id, t.org_id, t.agent_id, case new.state when 'done' then 'reply' else 'failed' end)
  on conflict do nothing;
  return null;
end;
$$;
