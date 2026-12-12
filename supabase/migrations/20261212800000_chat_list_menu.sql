-- Holding a chat in Equipo, as in WhatsApp (chat-like-whatsapp.md, Álvaro 2026-12-12): «Fijar», «Silenciar»
-- and «Marcar como no leído». Each is one person's own view of one chat, private to them. A chat is an agent's
-- (agent_id) or General (agent_id null): keyed by the agent, not the thread, since an agent's chat may not
-- have a thread until someone writes in it.
--
-- Silencing is a push switch, so it extends push_mutes and wants_push rather than starting a second mute:
-- kind 'chat', with an end (`until`, null for «Siempre»). Every place that queues a push already asks
-- wants_push, so a silenced chat queues nothing until its end passes.
--
-- Pins and the unread mark are new: chat_marks. Up to three pinned chats per person and organisation;
-- the unread mark lasts until the person opens the chat (mark_thread_read) or says «Marcar como leído».

-- Silencing --------------------------------------------------------------------------

alter table public.push_mutes add column until timestamptz;

alter table public.push_mutes drop constraint push_mutes_kind_check;
alter table public.push_mutes add constraint push_mutes_kind_check
  check (kind in ('all', 'daily', 'general', 'reply', 'failed', 'chat'));
-- A chat is an agent's or General (no agent); the other kinds keep their scope.
alter table public.push_mutes drop constraint push_mutes_scope;
alter table public.push_mutes add constraint push_mutes_scope
  check (kind = 'chat' or (kind in ('reply', 'failed')) = (agent_id is not null));
-- Only a chat's silence ends by itself; a switch stays off until the person turns it on.
alter table public.push_mutes add constraint push_mutes_until check (kind = 'chat' or until is null);

/** As 20261210300000_push_settings.sql's, with a silenced chat: an agent's replies and failures, or General, until its end. */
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
              or (m.kind = push_kind and m.agent_id is not distinct from target_agent)
              or (m.kind = 'chat' and (
                    (push_kind in ('reply', 'failed') and m.agent_id is not null and m.agent_id = target_agent)
                    or (push_kind = 'general' and m.agent_id is null and target_agent is null))))
     );
$$;

revoke execute on function public.wants_push(uuid, uuid, uuid, text) from public, anon, authenticated;

/** Checks the caller may hold this chat in this organisation: a member, and for an agent's chat, one they may see. */
create function public.check_chat_holder(target_org uuid, target_agent uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or target_org is null or not public.is_member(target_org) then
    raise exception 'not a member of this organisation' using errcode = '42501';
  end if;
  if target_agent is not null
     and (not exists (select 1 from public.agents a where a.id = target_agent and a.org_id = target_org)
          or public.agent_level(target_agent) = 'none') then
    raise exception 'agent not found' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.check_chat_holder(uuid, uuid) from public, anon, authenticated;

/** The caller silences one chat (an agent's, or General with no agent) for 8 hours, a week or always; null lifts it. */
create function public.set_chat_muted(target_org uuid, target_agent uuid, mute_for text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_chat_holder(target_org, target_agent);
  if mute_for is not null and mute_for not in ('eight_hours', 'week', 'always') then
    raise exception 'mute_for must be eight_hours, week, always or null' using errcode = '22023';
  end if;

  if mute_for is null then
    delete from public.push_mutes m
    where m.user_id = auth.uid() and m.org_id = target_org
      and m.agent_id is not distinct from target_agent and m.kind = 'chat';
    return;
  end if;

  insert into public.push_mutes (user_id, org_id, agent_id, kind, until)
  values (auth.uid(), target_org, target_agent, 'chat',
          case mute_for when 'eight_hours' then now() + interval '8 hours' when 'week' then now() + interval '7 days' end)
  on conflict on constraint push_mutes_once
  do update set until = excluded.until, created_at = now();
end;
$$;

revoke execute on function public.set_chat_muted(uuid, uuid, text) from public, anon;
grant execute on function public.set_chat_muted(uuid, uuid, text) to authenticated;

-- Pins and the unread mark -----------------------------------------------------------

create table public.chat_marks (
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The agent's chat; null is General.
  agent_id uuid references public.agents (id) on delete cascade,
  -- When it was pinned: pinned chats go first in this order. General is always first, so never pinned.
  pinned_at timestamptz check (agent_id is not null or pinned_at is null),
  -- «Marcar como no leído»: unread for this person until they open it.
  unread boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint chat_marks_once unique nulls not distinct (user_id, org_id, agent_id)
);

create index chat_marks_agent on public.chat_marks (agent_id) where agent_id is not null;

alter table public.chat_marks enable row level security;

create policy "a person reads their own chat marks, in their organisations"
  on public.chat_marks for select to authenticated
  using (user_id = auth.uid() and public.is_member(org_id));

-- Written only through the functions below.
revoke insert, update, delete, truncate on public.chat_marks from anon, authenticated;

/** The caller pins or unpins an agent's chat; three pinned at most per organisation, never the main agent's. */
create function public.set_chat_pinned(target_org uuid, target_agent uuid, pin boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_chat_holder(target_org, target_agent);
  if target_agent is null then
    raise exception 'General is always first' using errcode = '22023';
  end if;
  if exists (select 1 from public.agents a where a.id = target_agent and a.is_main) then
    raise exception 'the main agent is always first' using errcode = '22023';
  end if;
  if pin is null then
    raise exception 'say pinned or not' using errcode = '22023';
  end if;

  if not pin then
    update public.chat_marks c set pinned_at = null, updated_at = now()
    where c.user_id = auth.uid() and c.org_id = target_org and c.agent_id = target_agent;
    return;
  end if;

  -- One pin at a time per person and organisation, so two at once can't both pass the count.
  perform pg_advisory_xact_lock(hashtextextended('chat_pins:' || auth.uid()::text || ':' || target_org::text, 0));
  if exists (select 1 from public.chat_marks c
             where c.user_id = auth.uid() and c.org_id = target_org and c.agent_id = target_agent and c.pinned_at is not null) then
    return;
  end if;
  -- Only chats the person still sees count: an agent taken from them leaves its pin behind, harmless.
  if (select count(*) from public.chat_marks c
      where c.user_id = auth.uid() and c.org_id = target_org and c.pinned_at is not null
        and public.agent_level(c.agent_id) <> 'none') >= 3 then
    raise exception 'three pinned chats at most' using errcode = '54000';
  end if;

  insert into public.chat_marks (user_id, org_id, agent_id, pinned_at)
  values (auth.uid(), target_org, target_agent, clock_timestamp())
  on conflict on constraint chat_marks_once
  do update set pinned_at = excluded.pinned_at, updated_at = now();
end;
$$;

revoke execute on function public.set_chat_pinned(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_chat_pinned(uuid, uuid, boolean) to authenticated;

/**
 * The caller marks a chat unread, or read: read clears the mark and reads the chat up to now, as opening it does.
 * Only a chat that has a thread is marked unread: opening one without it reads nothing, so the mark would never clear.
 */
create function public.set_chat_unread(target_org uuid, target_agent uuid, mark boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  chat uuid;
begin
  perform public.check_chat_holder(target_org, target_agent);
  if mark is null then
    raise exception 'say unread or not' using errcode = '22023';
  end if;

  select t.id into chat from public.threads t
  where t.org_id = target_org
    and ((target_agent is null and t.kind = 'general') or (t.kind = 'agent' and t.agent_id = target_agent))
  order by t.created_at
  limit 1;

  if mark then
    if chat is null then
      raise exception 'thread not found' using errcode = 'P0002';
    end if;
    insert into public.chat_marks (user_id, org_id, agent_id, unread)
    values (auth.uid(), target_org, target_agent, true)
    on conflict on constraint chat_marks_once
    do update set unread = true, updated_at = now();
    return;
  end if;

  update public.chat_marks c set unread = false, updated_at = now()
  where c.user_id = auth.uid() and c.org_id = target_org and c.agent_id is not distinct from target_agent and c.unread;
  if chat is not null then
    perform public.mark_thread_read(chat);
  end if;
end;
$$;

revoke execute on function public.set_chat_unread(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_chat_unread(uuid, uuid, boolean) to authenticated;

/** As 20261118100000_thread_reads.sql's, also clearing the person's «no leído» on that chat: opening it reads it. */
create or replace function public.mark_thread_read(target_thread uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.threads;
begin
  select * into t from public.threads x where x.id = target_thread;
  if not found or public.thread_level(target_thread) = 'none' then
    raise exception 'thread not found' using errcode = 'P0002';
  end if;
  insert into public.thread_reads (thread_id, user_id, org_id, read_at)
  values (t.id, auth.uid(), t.org_id, clock_timestamp())
  on conflict (thread_id, user_id) do update set read_at = clock_timestamp();
  update public.chat_marks c set unread = false, updated_at = now()
  where c.user_id = auth.uid() and c.org_id = t.org_id and c.unread
    and ((t.kind = 'general' and c.agent_id is null) or (t.kind = 'agent' and c.agent_id = t.agent_id));
end;
$$;
