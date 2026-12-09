-- Creating an agent by talking to the main agent (docs/plans/ongoing/agent-builder.md, slice 2).
--
-- An owner tells the main agent what they want in a conversation of its own, a thread of kind
-- `draft`: its agent is the main agent, only the organisation's owners read and write it (every
-- owner, so whoever adjusts the agent later sees why it was made as it was), and it is not listed
-- among the chats. While they talk, the main agent writes the agent's draft, `agent_drafts`, which
-- the screen above the conversation reads live. «Que empiece» turns the draft into the agent. Nothing
-- is real before that: no agent row, no routine, no connector granted.
--
-- Since group-chat-per-agent an agent has one chat (threads_one_per_agent); a draft's conversation is
-- a second thread with the main agent, so the index keeps to agents' chats, and agent_chat() picks the
-- agent's chat by its kind.

-- The draft's thread ------------------------------------------------------------------

alter table public.threads drop constraint threads_kind_check;
alter table public.threads add constraint threads_kind_check check (kind in ('agent', 'general', 'draft'));
alter table public.threads drop constraint threads_kind_agent;
alter table public.threads add constraint threads_kind_agent check ((kind = 'general') = (agent_id is null));

drop index public.threads_one_per_agent;
create unique index threads_one_per_agent on public.threads (agent_id) where kind = 'agent';

/** An agent's chat, opened the first time anyone or anything writes in it. Returns its id. */
create or replace function public.agent_chat(target_agent uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  chat uuid;
begin
  select * into a from public.agents x where x.id = target_agent;
  if not found then
    raise exception 'agent not found' using errcode = 'P0002';
  end if;
  insert into public.threads (org_id, agent_id, title, created_by)
  values (a.org_id, a.id, left(a.name, 120), auth.uid())
  on conflict (agent_id) where kind = 'agent' do nothing;
  select t.id into chat from public.threads t where t.agent_id = a.id and t.kind = 'agent';
  return chat;
end;
$$;

/**
 * A member's level on a chat: on an agent's, their level on the agent; on General, `talk` for every
 * member; on a draft's conversation, `talk` for the organisation's owners and nothing for anyone
 * else, whatever their level on the main agent. For the engine (service role); thread_level() is it
 * for the signed-in person, and the policies on threads and messages read that.
 */
create or replace function public.thread_level_for(target_thread uuid, member uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case t.kind
      when 'general' then
        case when exists (select 1 from public.memberships m where m.org_id = t.org_id and m.user_id = member)
          then 'talk' else 'none' end
      when 'draft' then
        case when exists (select 1 from public.memberships m where m.org_id = t.org_id and m.user_id = member and m.role = 'owner')
          then 'talk' else 'none' end
      else public.agent_level_for(t.agent_id, member)
    end
    from public.threads t
    where t.id = target_thread
  ), 'none');
$$;

-- Each chat the person sees, General included, with its newest word. A draft's conversation is not
-- a chat: it is reached from «Nuevo agente» and Equipo's open-draft row.
drop function public.my_threads(uuid, uuid);
create function public.my_threads(target_org uuid, target_agent uuid default null)
returns table (
  id uuid,
  kind text,
  agent_id uuid,
  title text,
  created_at timestamptz,
  last_message_at timestamptz,
  last_author text,
  last_text text,
  last_voice_ms integer,
  unread boolean,
  following boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id, t.kind, t.agent_id, t.title, t.created_at, t.last_message_at,
         lm.author_name, lm.text, lm.voice_ms,
         coalesce(lm.author_user is distinct from auth.uid()
                  and coalesce(lm.finished_at, lm.created_at) > coalesce(r.read_at, '-infinity'), false),
         public.follows_thread(t.id, auth.uid())
  from public.threads t
  left join public.thread_reads r on r.thread_id = t.id and r.user_id = auth.uid()
  left join lateral (
    select m.author_name, m.author_user, m.created_at, m.finished_at,
           (select string_agg(p->>'text', ' ') from jsonb_array_elements(m.parts) p where p->>'type' = 'text') as text,
           (select round((p->>'durationMs')::numeric)::integer from jsonb_array_elements(m.parts) p
            where p->>'type' = 'voice' and jsonb_typeof(p->'durationMs') = 'number' limit 1) as voice_ms
    from public.messages m
    where m.thread_id = t.id
    order by m.created_at desc
    limit 1
  ) lm on true
  where t.org_id = target_org and t.kind <> 'draft' and (target_agent is null or t.agent_id = target_agent)
  order by t.last_message_at desc
  limit 200;
$$;

revoke execute on function public.my_threads(uuid, uuid) from public, anon;
grant execute on function public.my_threads(uuid, uuid) to authenticated;

-- The draft ---------------------------------------------------------------------------

create table public.agent_drafts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The conversation it is made in, with the main agent.
  thread_id uuid not null unique references public.threads (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  -- The agent it became, once started.
  agent_id uuid references public.agents (id) on delete set null,
  name text check (length(trim(name)) between 1 and 60),
  -- The same choices as agents' own checks.
  ghost text not null default 'base' check (ghost in ('base', 'secretaria', 'incorporacion', 'finanzas', 'redes', 'productor')),
  department text check (department in ('direccion', 'finanzas', 'legal', 'producto', 'marketing')),
  -- Its one line, as create_agent takes it.
  description text check (length(description) <= 300),
  -- Its instructions, as agents.task.
  task text check (length(task) <= 40000),
  -- The connected accounts it will use, by provider; null for every one, as agents.accounts.
  accounts text[] check (cardinality(accounts) <= 20),
  -- Its first routines, in agent_routines' fields (title, instruction, kind, weekdays, month_day,
  -- hour, minute), checked by update_agent_draft.
  routines jsonb not null default '[]' check (jsonb_typeof(routines) = 'array' and jsonb_array_length(routines) <= 5),
  -- What a trial run would have done today (slice 3).
  trial jsonb,
  status text not null default 'open' check (status in ('open', 'started', 'abandoned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Only a started draft points at its agent (which may since have been removed).
  check (status = 'started' or agent_id is null)
);

create index agent_drafts_open on public.agent_drafts (org_id) where status = 'open';

alter table public.agent_drafts enable row level security;

create policy "owners read their organisation's drafts"
  on public.agent_drafts for select to authenticated
  using (public.is_owner(org_id));

-- Written only through the functions below.
revoke insert, update, delete, truncate on public.agent_drafts from anon, authenticated;

alter publication supabase_realtime add table public.agent_drafts;

/** The draft, locked, if the caller is one of its organisation's owners and it is still open. */
create function public.open_draft_for_owner(target_draft uuid)
returns public.agent_drafts
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.agent_drafts;
begin
  select * into d from public.agent_drafts x where x.id = target_draft for update;
  if not found or not public.is_owner(d.org_id) then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  if d.status <> 'open' then
    raise exception 'this draft is no longer open' using errcode = '22023';
  end if;
  return d;
end;
$$;

revoke execute on function public.open_draft_for_owner(uuid) from public, anon, authenticated;

/**
 * «Nuevo agente», «Seguir»: opens the conversation with the main agent, owners only, with the
 * person's words as its first message, and the empty draft beside it. Returns the draft.
 */
create function public.create_agent_draft(target_org uuid, body text)
returns public.agent_drafts
language plpgsql
security definer
set search_path = ''
as $$
declare
  main uuid;
  chat uuid;
  d public.agent_drafts;
begin
  if not public.is_owner(target_org) then
    raise exception 'only an owner adds agents' using errcode = '42501';
  end if;
  if nullif(trim(body), '') is null or length(trim(body)) > 8000 then
    raise exception 'a message of up to 8000 characters is required' using errcode = '22023';
  end if;
  -- A ceiling so one organisation cannot fill the table with drafts left half made.
  if (select count(*) from public.agent_drafts x where x.org_id = target_org and x.status = 'open') >= 10 then
    raise exception 'too many drafts' using errcode = '54000';
  end if;
  select a.id into main from public.agents a where a.org_id = target_org and a.is_main;
  if main is null then
    raise exception 'this organisation has no main agent' using errcode = 'P0002';
  end if;

  insert into public.threads (org_id, kind, agent_id, title, created_by)
  values (target_org, 'draft', main, 'Nuevo agente', auth.uid())
  returning id into chat;
  insert into public.agent_drafts (org_id, thread_id, created_by)
  values (target_org, chat, auth.uid())
  returning * into d;
  perform public.post_message(chat, body);
  return d;
end;
$$;

revoke execute on function public.create_agent_draft(uuid, text) from public, anon;
grant execute on function public.create_agent_draft(uuid, text) to authenticated;

/** Whether `v` is a whole JSON number from `lo` to `hi`. */
create function public.json_int_between(v jsonb, lo integer, hi integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric between lo and hi and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric) else false end;
$$;

/** Whether a draft's routine has agent_routines' fields, each as that table checks it. */
create function public.valid_draft_routine(r jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(r) is distinct from 'object'
     or jsonb_typeof(r->'title') is distinct from 'string' or length(trim(r->>'title')) not between 1 and 80
     or jsonb_typeof(r->'instruction') is distinct from 'string' or length(trim(r->>'instruction')) not between 1 and 2000
     or not public.json_int_between(r->'hour', 0, 23)
     or (jsonb_typeof(r->'minute') is not null and jsonb_typeof(r->'minute') <> 'null' and not public.json_int_between(r->'minute', 0, 59)) then
    return false;
  end if;
  if r->>'kind' = 'monthly' then
    return public.json_int_between(r->'month_day', 1, 28);
  end if;
  if r->>'kind' = 'days' then
    return jsonb_typeof(r->'weekdays') = 'array'
       and jsonb_array_length(r->'weekdays') between 1 and 7
       and not exists (select 1 from jsonb_array_elements(r->'weekdays') w where not public.json_int_between(w, 1, 7));
  end if;
  return false;
end;
$$;

/**
 * The main agent writing the draft as the owner it talks with (agent_draft_update): only the
 * draft's fields, each checked as the live functions check them. A key set to null clears it.
 * Changes nothing live, so it needs no approval (settings.ts, «draft»). Returns the draft.
 */
create function public.update_agent_draft(target_draft uuid, patch jsonb)
returns public.agent_drafts
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.agent_drafts;
  k text;
  r jsonb;
  clean jsonb := '[]';
begin
  d := public.open_draft_for_owner(target_draft);
  if jsonb_typeof(patch) is distinct from 'object' then
    raise exception 'the change is an object' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(patch) loop
    if k not in ('name', 'ghost', 'department', 'description', 'task', 'accounts', 'routines') then
      raise exception 'a draft has no field %', k using errcode = '22023';
    end if;
  end loop;

  if patch ? 'name' then
    d.name := nullif(trim(patch->>'name'), '');
    if length(d.name) > 60 then
      raise exception 'a name of up to 60 characters' using errcode = '22023';
    end if;
  end if;
  if patch ? 'ghost' then
    d.ghost := coalesce(patch->>'ghost', 'base');
  end if;
  if patch ? 'department' then
    d.department := patch->>'department';
  end if;
  if patch ? 'description' then
    d.description := nullif(trim(patch->>'description'), '');
    if length(d.description) > 300 then
      raise exception 'a description of up to 300 characters' using errcode = '22023';
    end if;
  end if;
  if patch ? 'task' then
    d.task := nullif(trim(patch->>'task'), '');
    if length(d.task) > 40000 then
      raise exception 'instructions of up to 40000 characters' using errcode = '22023';
    end if;
  end if;
  if patch ? 'accounts' then
    if jsonb_typeof(patch->'accounts') = 'null' then
      d.accounts := null;
    elsif jsonb_typeof(patch->'accounts') <> 'array'
       or exists (select 1 from jsonb_array_elements(patch->'accounts') e
                  where jsonb_typeof(e) <> 'string' or length(e #>> '{}') not between 1 and 40) then
      raise exception 'accounts are a list of providers' using errcode = '22023';
    else
      d.accounts := array(select distinct e from jsonb_array_elements_text(patch->'accounts') e order by e);
    end if;
  end if;
  if patch ? 'routines' then
    if jsonb_typeof(patch->'routines') <> 'array' or jsonb_array_length(patch->'routines') > 5 then
      raise exception 'up to 5 routines' using errcode = '22023';
    end if;
    -- Each one as agent_routines' own checks: days of the week or a day of the month, once a day.
    for r in select * from jsonb_array_elements(patch->'routines') loop
      if not public.valid_draft_routine(r) then
        raise exception 'a routine has a title, an instruction, days of the week or a day of the month (1 to 28), and an hour' using errcode = '22023';
      end if;
      clean := clean || jsonb_build_array(jsonb_build_object(
        'title', trim(r->>'title'),
        'instruction', trim(r->>'instruction'),
        'kind', r->>'kind',
        'weekdays', case when r->>'kind' = 'days' then (select jsonb_agg(distinct (w #>> '{}')::int) from jsonb_array_elements(r->'weekdays') w) end,
        'month_day', case when r->>'kind' = 'monthly' then (r->>'month_day')::int end,
        'hour', (r->>'hour')::int,
        'minute', coalesce((r->>'minute')::int, 0)));
    end loop;
    d.routines := clean;
  end if;

  update public.agent_drafts
     set name = d.name, ghost = d.ghost, department = d.department, description = d.description,
         task = d.task, accounts = d.accounts, routines = d.routines, updated_at = now()
   where id = d.id
  returning * into d;
  return d;
end;
$$;

revoke execute on function public.update_agent_draft(uuid, jsonb) from public, anon;
grant execute on function public.update_agent_draft(uuid, jsonb) to authenticated;

/**
 * «Que empiece»: the draft becomes the agent, in one transaction: created as create_agent does
 * (its slug from its name, agents_fill_slug), with its instructions and accounts, and each of its
 * routines through create_routine, as the owner. Needs a name and instructions. Returns the agent.
 * The engine calls it as the person (POST /agent-drafts/:id/start), then writes the instructions
 * to the record.
 */
create function public.start_agent_draft(target_draft uuid)
returns public.agents
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.agent_drafts;
  a public.agents;
  r jsonb;
begin
  d := public.open_draft_for_owner(target_draft);
  if d.name is null or d.task is null then
    raise exception 'a draft needs a name and instructions to start' using errcode = '22023';
  end if;

  a := public.create_agent(d.org_id, d.name, d.ghost, coalesce(d.department, 'direccion'), d.description);
  update public.agents set task = d.task, accounts = d.accounts where id = a.id returning * into a;
  for r in select * from jsonb_array_elements(d.routines) loop
    perform public.create_routine(
      a.id, r->>'title', r->>'instruction', r->>'kind',
      case when r->>'kind' = 'days' then array(select (w #>> '{}')::smallint from jsonb_array_elements(r->'weekdays') w) end,
      (r->>'month_day')::smallint, (r->>'hour')::smallint, (r->>'minute')::smallint);
  end loop;

  update public.agent_drafts set status = 'started', agent_id = a.id, updated_at = now() where id = d.id;
  return a;
end;
$$;

revoke execute on function public.start_agent_draft(uuid) from public, anon;
grant execute on function public.start_agent_draft(uuid) to authenticated;

/** Equipo's «Descartar» on a draft left half made. Its conversation stays, as history. */
create function public.abandon_agent_draft(target_draft uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.agent_drafts;
begin
  d := public.open_draft_for_owner(target_draft);
  update public.agent_drafts set status = 'abandoned', updated_at = now() where id = d.id;
end;
$$;

revoke execute on function public.abandon_agent_draft(uuid) from public, anon;
grant execute on function public.abandon_agent_draft(uuid) to authenticated;

-- Pushes ------------------------------------------------------------------------------

/**
 * As 20261128900000_general_chat.sql's, with the draft's conversation: the main agent's reply there
 * opens «Nuevo agente» on that draft, not the main agent's chat.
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
  on conflict do nothing;
  return null;
end;
$$;

revoke execute on function public.json_int_between(jsonb, integer, integer) from public, anon, authenticated;
revoke execute on function public.valid_draft_routine(jsonb) from public, anon, authenticated;
