-- Avisos (agent-pings.md slice 3, Álvaro 2026-12-13): a named notification that belongs to an agent, such as the
-- Releaser's «Release publicada». A person asks for it, the agent proposes it and that person confirms it from a
-- card (settings.ts, settings_create_aviso); the agent fires it by ending a message with `<aviso>clave</aviso>`,
-- and whoever wants it gets «<agent> · <label>», the label fixed when it was made, never the agent's words.
--
-- - agent_avisos: one row per aviso, its key unique per agent; read by whoever may see the agent.
-- - create_agent_aviso / delete_agent_aviso: made by whoever may talk to the agent, deleted by its creator or an owner.
-- - push_mutes kind 'aviso' with aviso_id: a person switches one off for themselves (set_aviso_switch); everything
--   starts on, as every other switch.
-- - messages.aviso_id: messages_take_ping finds the agent's `<aviso>`, takes it out of the text and gives the
--   message the level `aviso`; messages_notify then tells, at once, whoever wants it among the agent's followers,
--   the aviso's creator, whoever asked and whoever it @mentions. Not held at night: a person asked for it.
-- - Later, an outside event (a GitHub release published) may fire one with no model in between: agent_avisos is
--   where such a trigger would be stored.
--
-- Nothing an installed app reads changes shape: the app reads agent_avisos only once it knows them, and push_mutes
-- rows of kind 'aviso' are ignored by older apps' readers (they keep only the kinds they know).

-- The avisos ----------------------------------------------------------------------------------------------------

create table public.agent_avisos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(key) <= 40),
  label text not null check (label = trim(label) and length(label) between 1 and 60),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint agent_avisos_key_once unique (agent_id, key)
);

create index agent_avisos_org on public.agent_avisos (org_id);

alter table public.agent_avisos enable row level security;

create policy "a member reads the avisos of the agents they may see"
  on public.agent_avisos for select to authenticated
  using (public.is_member(org_id) and public.agent_level(agent_id) <> 'none');

revoke insert, update, delete, truncate on public.agent_avisos from anon, authenticated;

/** The caller makes an aviso for an agent they may talk to; its id. At most ten per agent. */
create function public.create_agent_aviso(target_agent uuid, aviso_key text, aviso_label text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  made uuid;
begin
  select * into a from public.agents x where x.id = target_agent;
  if auth.uid() is null or not found or not public.is_member(a.org_id) or public.agent_level(target_agent) <> 'talk' then
    raise exception 'you may not talk to this agent' using errcode = '42501';
  end if;
  if aviso_key is null or aviso_key !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(aviso_key) > 40 then
    raise exception 'a key is up to 40 lowercase letters, digits and hyphens' using errcode = '22023';
  end if;
  if aviso_label is null or aviso_label <> trim(aviso_label) or length(aviso_label) not between 1 and 60 then
    raise exception 'a label is 1 to 60 characters' using errcode = '22023';
  end if;
  if (select count(*) from public.agent_avisos v where v.agent_id = target_agent) >= 10 then
    raise exception 'an agent has ten avisos at most' using errcode = '22023';
  end if;
  insert into public.agent_avisos (org_id, agent_id, key, label, created_by)
  values (a.org_id, target_agent, aviso_key, aviso_label, auth.uid())
  returning id into made;
  return made;
exception when unique_violation then
  raise exception 'this agent already has an aviso with that key' using errcode = '23505';
end;
$$;

revoke execute on function public.create_agent_aviso(uuid, text, text) from public, anon;
grant execute on function public.create_agent_aviso(uuid, text, text) to authenticated;

/** The aviso's creator, or an owner of its organisation, deletes it; everyone's switch for it goes with it. */
create function public.delete_agent_aviso(target_aviso uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.agent_avisos;
begin
  select * into v from public.agent_avisos x where x.id = target_aviso;
  if auth.uid() is null or not found or not public.is_member(v.org_id)
     or not (v.created_by = auth.uid() or public.is_owner(v.org_id)) then
    raise exception 'only who made the aviso, or an owner, deletes it' using errcode = '42501';
  end if;
  delete from public.agent_avisos x where x.id = target_aviso;
end;
$$;

revoke execute on function public.delete_agent_aviso(uuid) from public, anon;
grant execute on function public.delete_agent_aviso(uuid) to authenticated;

-- A person's switch ---------------------------------------------------------------------------------------------

alter table public.push_mutes add column aviso_id uuid references public.agent_avisos (id) on delete cascade;

alter table public.push_mutes drop constraint push_mutes_kind_check;
alter table public.push_mutes add constraint push_mutes_kind_check
  check (kind in ('all', 'daily', 'general', 'reply', 'failed', 'chat', 'aviso'));
-- An aviso's switch names the aviso and its agent; every other kind keeps its scope and names none.
alter table public.push_mutes drop constraint push_mutes_scope;
alter table public.push_mutes add constraint push_mutes_scope
  check (case kind
           when 'aviso' then agent_id is not null and aviso_id is not null
           when 'chat' then aviso_id is null
           else aviso_id is null and (kind in ('reply', 'failed')) = (agent_id is not null)
         end);
-- An agent has several avisos: each one's switch is its own row.
alter table public.push_mutes drop constraint push_mutes_once;
alter table public.push_mutes add constraint push_mutes_once unique nulls not distinct (user_id, org_id, agent_id, kind, aviso_id);

/**
 * As 20261212900000_chat_list_menu.sql's, with avisos: a silenced chat silences its agent's avisos too, and one
 * aviso's switch says nothing of the others (wants_aviso reads it).
 */
create or replace function public.wants_push(person uuid, target_org uuid, target_agent uuid, push_kind text)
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
         and (m.until is null or m.until > now())
         and (m.kind = 'all'
              or (m.kind = push_kind and m.kind <> 'aviso' and m.agent_id is not distinct from target_agent)
              or (m.kind = 'chat' and (
                    (push_kind in ('reply', 'failed', 'aviso') and m.agent_id is not null and m.agent_id = target_agent)
                    or (push_kind = 'general' and m.agent_id is null and target_agent is null))))
     );
$$;

revoke execute on function public.wants_push(uuid, uuid, uuid, text) from public, anon, authenticated;

/** Whether this person wants this aviso: their pushes not paused, its organisation and chat not off, and it not switched off. */
create function public.wants_aviso(person uuid, target_aviso uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.agent_avisos v
    where v.id = target_aviso
      and public.wants_push(person, v.org_id, v.agent_id, 'aviso')
      and not exists (
        select 1 from public.push_mutes m
        where m.user_id = person and m.kind = 'aviso' and m.aviso_id = v.id
      )
  );
$$;

revoke execute on function public.wants_aviso(uuid, uuid) from public, anon, authenticated;

/** The caller switches one aviso of an agent they may see on or off, for themselves. */
create function public.set_aviso_switch(target_aviso uuid, turn_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.agent_avisos;
begin
  select * into v from public.agent_avisos x where x.id = target_aviso;
  if auth.uid() is null or not found or not public.is_member(v.org_id) or public.agent_level(v.agent_id) = 'none' then
    raise exception 'not an aviso of an agent you may see' using errcode = '42501';
  end if;
  if turn_on is null then
    raise exception 'say on or off' using errcode = '22023';
  end if;
  if turn_on then
    delete from public.push_mutes m where m.user_id = auth.uid() and m.kind = 'aviso' and m.aviso_id = v.id;
  else
    insert into public.push_mutes (user_id, org_id, agent_id, kind, aviso_id)
    values (auth.uid(), v.org_id, v.agent_id, 'aviso', v.id)
    on conflict on constraint push_mutes_once do nothing;
  end if;
end;
$$;

revoke execute on function public.set_aviso_switch(uuid, boolean) from public, anon;
grant execute on function public.set_aviso_switch(uuid, boolean) to authenticated;

-- Firing one ----------------------------------------------------------------------------------------------------

alter table public.messages add column aviso_id uuid references public.agent_avisos (id) on delete set null;

/** As 20261213950000_agent_ping_levels.sql's, also finding an aviso the agent fires (`<aviso>clave</aviso>`). */
create or replace function public.messages_take_ping()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  named text;
  aviso_key text;
  found_aviso uuid;
begin
  if new.author_kind <> 'agent' then
    return new;
  end if;
  if exists (select 1 from jsonb_array_elements(new.parts) p where p->>'type' = 'text' and p->>'text' ~* '<nivel>') then
    select public.ping_named(p->>'text') into named
    from jsonb_array_elements(new.parts) with ordinality as x(p, i)
    where p->>'type' = 'text' and public.ping_named(p->>'text') is not null
    order by i desc
    limit 1;
    new.ping := case when new.aviso_id is not null then 'aviso' else coalesce(named, new.ping) end;
    new.parts := (
      select coalesce(jsonb_agg(
        case when p->>'type' = 'text' and p->>'text' ~* '<nivel>'
          then jsonb_set(p, '{text}', to_jsonb(regexp_replace(
            regexp_replace(p->>'text', '[`*]*<nivel>[^<]*(</nivel>)?[`*]*', '', 'gi'), '^\s+|\s+$', '', 'g')))
          else p
        end order by i), '[]'::jsonb)
      from jsonb_array_elements(new.parts) with ordinality as x(p, i)
    );
  end if;
  -- One of the agent's avisos, `<aviso>clave</aviso>`, in its own chat: the message fires it, and that is its level.
  if exists (select 1 from jsonb_array_elements(new.parts) p where p->>'type' = 'text' and p->>'text' ~* '<aviso>') then
    select lower(trim((regexp_match(p->>'text', '<aviso>([^<]*)</aviso>', 'i'))[1])) into aviso_key
    from jsonb_array_elements(new.parts) with ordinality as x(p, i)
    where p->>'type' = 'text' and p->>'text' ~* '<aviso>[^<]*</aviso>'
    order by i desc
    limit 1;
    select v.id into found_aviso
    from public.agent_avisos v
    join public.threads t on t.id = new.thread_id and t.kind = 'agent' and t.agent_id = v.agent_id
    where v.agent_id = new.author_agent and v.key = aviso_key;
    if found_aviso is not null then
      new.aviso_id := found_aviso;
      new.ping := 'aviso';
    end if;
    new.parts := (
      select coalesce(jsonb_agg(
        case when p->>'type' = 'text' and p->>'text' ~* '<aviso>'
          then jsonb_set(p, '{text}', to_jsonb(regexp_replace(
            regexp_replace(p->>'text', '[`*]*<aviso>[^<]*(</aviso>)?[`*]*', '', 'gi'), '^\s+|\s+$', '', 'g')))
          else p
        end order by i), '[]'::jsonb)
      from jsonb_array_elements(new.parts) with ordinality as x(p, i)
    );
  end if;
  if new.ping is null and new.state in ('done', 'failed') then
    new.ping := case
      when exists (select 1 from public.messages q where q.id = new.reply_to and q.author_kind = 'person') then 'contesta'
      else 'informa'
    end;
  end if;
  return new;
end;
$$;


/** As 20261213950000_agent_ping_levels.sql's, telling an aviso's people at once with its label. */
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
         or (new.ping = 'te_necesita' and public.follows_agent(m.user_id, t.agent_id)))
    and public.thread_level_for(t.id, m.user_id) <> 'none'
    and exists (select 1 from public.device_tokens d where d.user_id = m.user_id)
    and public.wants_push(m.user_id, t.org_id, t.agent_id, 'reply')
  on conflict do nothing;
  return null;
end;
$$;
