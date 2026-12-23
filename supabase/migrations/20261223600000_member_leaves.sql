-- Leaving an organisation (docs/plans/ongoing/leave-and-export.md, slice 1; Álvaro 2026-12-23): an owner removes a
-- member, a person leaves by themselves, and an owner changes a role, which nothing did, so an only owner can hand over.
--
-- - One transaction, no half state: the membership goes at once, with what was only theirs there (levels, mutes,
--   reads, queued notices…). Those rows hang from the person, not from the membership, so they would stay: an old level
--   would win over a new invitation's, and a queued notice would still reach their phone.
-- - What is the organisation's stays, signed with their name: what they wrote, reacted, answered and decided.
-- - What they kept going passes to an owner: the agents that answered to them, their routines, the cards only they
--   could approve.
-- - The accounts they connected stop (decision 4): each is queued in connection_exits, and the engine's tick revokes it,
--   empties the vault and deletes the row (apps/engine/src/connectionExits.ts). An agent's own access in a customer's
--   tool (`guided`) is nobody's account and stays.
-- - Never without an owner: every function here locks the organisation's row before it looks at who its owners are, so
--   two owners who remove each other at the same moment leave one. `for no key update`: it excludes the others here and
--   not the inserts of a row that names the organisation, which would deadlock with set_agent_access.
-- - A personal space is its person's: nobody takes them out of it, nor do they leave it. It closes with them (slice 3).

create table public.connection_exits (
  connection_id uuid primary key references public.connections (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- Whoever connected it and left. Connected again by someone else meanwhile, it is theirs and stays. No foreign key:
  -- it must outlive the account, when that is deleted.
  left_by uuid not null,
  queued_at timestamptz not null default now()
);

create index connection_exits_org on public.connection_exits (org_id);

-- The engine's alone.
alter table public.connection_exits enable row level security;
revoke all on public.connection_exits from anon, authenticated;

/**
 * Up to `max_rows` accounts to disconnect, oldest first, for the engine's tick. One connected again by someone else is
 * theirs now, and one whose person is back is theirs again: both are forgotten here.
 */
create function public.connection_exits_due(max_rows integer)
returns table (id uuid, org_id uuid, kind text, provider text, method text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.connection_exits x using public.connections c
  where c.id = x.connection_id
    and ((c.connected_by is not null and c.connected_by <> x.left_by)
         or exists (select 1 from public.memberships m where m.org_id = x.org_id and m.user_id = x.left_by));
  return query
    select c.id, c.org_id, c.kind, c.provider, c.method
    from public.connection_exits x join public.connections c on c.id = x.connection_id
    order by x.queued_at, x.connection_id
    limit greatest(max_rows, 0);
end;
$$;

revoke execute on function public.connection_exits_due(integer) from public, anon, authenticated;
grant execute on function public.connection_exits_due(integer) to service_role;

/** The owner who takes over from `person`: whoever has been one longest. Null when there is no other. */
create function public.next_owner(target_org uuid, person uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select m.user_id from public.memberships m
  where m.org_id = target_org and m.role = 'owner' and m.user_id <> person
  order by m.created_at, m.user_id limit 1;
$$;

revoke execute on function public.next_owner(uuid, uuid) from public, anon, authenticated;

/** Whether it is `person`'s own personal space. */
create function public.is_own_space(target_org uuid, person uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.organizations o where o.id = target_org and o.kind = 'personal' and o.created_by = person);
$$;

revoke execute on function public.is_own_space(uuid, uuid) from public, anon, authenticated;

/**
 * An account connected by someone who is no longer in the organisation: they were removed while they signed in (a
 * Claude subscription's sign-in takes up to ten minutes). Queued like the ones they already had.
 */
create function public.queue_left_connection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.connected_by is null or new.kind not in ('ai', 'account') then
    return new;
  end if;
  -- Waits for end_membership when it is under way, then sees that the person is gone.
  perform 1 from public.memberships m where m.org_id = new.org_id and m.user_id = new.connected_by for key share;
  if not found then
    insert into public.connection_exits (connection_id, org_id, left_by) values (new.id, new.org_id, new.connected_by)
    on conflict (connection_id) do update set left_by = excluded.left_by, queued_at = now();
  end if;
  return new;
end;
$$;

revoke execute on function public.queue_left_connection() from public, anon, authenticated;

create trigger connections_queue_left
  after insert or update of connected_by on public.connections
  for each row execute function public.queue_left_connection();

/** A card only its requester could decide, proposed by an answer still being written when they left: an owner's. */
create function public.agent_actions_decider_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.decider = 'requester' and new.requested_by is not null
     and not exists (select 1 from public.memberships m where m.org_id = new.org_id and m.user_id = new.requested_by) then
    new.decider := 'owner';
  end if;
  return new;
end;
$$;

revoke execute on function public.agent_actions_decider_left() from public, anon, authenticated;

create trigger agent_actions_decider_left
  before insert on public.agent_actions
  for each row execute function public.agent_actions_decider_left();

/**
 * Takes `person` out of the organisation; `heir`, one of its owners, gets what they kept going. The caller has locked
 * the organisation's row and checked who asks and that an owner is left.
 */
create function public.end_membership(target_org uuid, person uuid, heir uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  h record;
begin
  -- Held until the end: an account being connected right now waits here, and is queued by its own trigger.
  perform 1 from public.memberships m where m.org_id = target_org and m.user_id = person for update;

  -- Handed over, before the membership goes: its trigger would leave those agents answering to nobody.
  perform public.lock_agent_chains(target_org);
  update public.agents a set reports_to = heir where a.org_id = target_org and a.reports_to = person;
  -- What the main agent asks each person of a personal space is asked of them alone.
  delete from public.agent_routines r where r.org_id = target_org and r.created_by = person and r.check_in is not null;
  update public.agent_routines r set created_by = heir where r.org_id = target_org and r.created_by = person;
  for h in update public.agent_actions a set decider = 'owner'
           where a.org_id = target_org and a.requested_by = person and a.decider = 'requester' and a.status = 'pending'
           returning a.id, a.message_id loop
    -- Its card says who decides too (ActionPart, packages/shared/src/chat.ts); without it, an owner.
    update public.messages m
    set parts = (
      select jsonb_agg(case when p->>'type' = 'action' and p->>'actionId' = h.id::text then p - 'decider' - 'requestedBy' else p end order by i)
      from jsonb_array_elements(m.parts) with ordinality x(p, i)
    )
    where m.id = h.message_id and jsonb_array_length(m.parts) > 0;
  end loop;

  -- A browser waiting for them, or in their hands: the run is told and carries on.
  for h in select b.id from public.browser_handoffs b
           where b.org_id = target_org and b.person_id = person and b.status in ('waiting', 'live')
           for update loop
    perform public.set_browser_handoff_status(h.id, 'cancelled', 'la persona ya no está en la empresa');
  end loop;

  insert into public.connection_exits (connection_id, org_id, left_by)
  select c.id, c.org_id, person from public.connections c
  where c.org_id = target_org and c.connected_by = person and c.kind in ('ai', 'account')
  on conflict (connection_id) do update set left_by = excluded.left_by, queued_at = now();

  -- Only theirs, only here. member_leaves.test.sql holds this list against the catalog.
  delete from public.agent_access x where x.org_id = target_org and x.user_id = person;
  delete from public.thread_reads x where x.org_id = target_org and x.user_id = person;
  delete from public.chat_marks x where x.org_id = target_org and x.user_id = person;
  delete from public.push_mutes x where x.org_id = target_org and x.user_id = person;
  delete from public.push_follows x where x.org_id = target_org and x.user_id = person;
  delete from public.push_outbox x where x.org_id = target_org and x.user_id = person;
  delete from public.decision_snoozes x where x.org_id = target_org and x.user_id = person;
  delete from public.action_snoozes x where x.org_id = target_org and x.user_id = person;
  delete from public.asked_questions x where x.org_id = target_org and x.user_id = person;
  delete from public.episode_progress x where x.org_id = target_org and x.user_id = person;
  delete from public.connection_attempts x where x.org_id = target_org and x.user_id = person;
  update public.channel_links l set space_id = null where l.user_id = person and l.space_id = target_org;
  -- An invitation still open to their address would let them back in.
  delete from public.invitations i
  where i.org_id = target_org and i.accepted_at is null
    and i.email = (select lower(u.email) from auth.users u where u.id = person);

  delete from public.memberships m where m.org_id = target_org and m.user_id = person;
end;
$$;

revoke execute on function public.end_membership(uuid, uuid, uuid) from public, anon, authenticated;

/** An owner takes someone out. Themselves: leave_organization. */
create function public.remove_member(target_org uuid, target_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.organizations o where o.id = target_org for no key update;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner removes someone' using errcode = '42501';
  end if;
  if target_user = auth.uid() then
    raise exception 'leave the organisation yourself' using errcode = '22023';
  end if;
  if target_user is null or not exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = target_user) then
    raise exception 'not a member of this organisation' using errcode = 'P0002';
  end if;
  if public.is_own_space(target_org, target_user) then
    raise exception 'a personal space is always its person''s' using errcode = '55000';
  end if;
  perform public.end_membership(target_org, target_user, auth.uid());
end;
$$;

/** A person leaves. The only owner can't: they make someone else one first, or close the organisation. */
create function public.leave_organization(target_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  heir uuid;
begin
  perform 1 from public.organizations o where o.id = target_org for no key update;
  if not found or not public.is_member(target_org) then
    raise exception 'not a member of this organisation' using errcode = '42501';
  end if;
  if public.is_own_space(target_org, auth.uid()) then
    raise exception 'a personal space is always its person''s' using errcode = '55000';
  end if;
  heir := public.next_owner(target_org, auth.uid());
  if heir is null then
    raise exception 'the only owner cannot leave' using errcode = '55000';
  end if;
  perform public.end_membership(target_org, auth.uid(), heir);
end;
$$;

/** An owner makes someone an owner or a member, themselves included while another owner is left. */
create function public.set_member_role(target_org uuid, target_user uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_role text;
  heir uuid;
begin
  perform 1 from public.organizations o where o.id = target_org for no key update;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner changes a role' using errcode = '42501';
  end if;
  if new_role is null or new_role not in ('owner', 'member') then
    raise exception 'role must be owner or member' using errcode = '22023';
  end if;
  select m.role into old_role from public.memberships m where m.org_id = target_org and m.user_id = target_user;
  if not found then
    raise exception 'not a member of this organisation' using errcode = 'P0002';
  end if;
  if old_role = new_role then
    return;
  end if;

  if new_role = 'owner' then
    update public.memberships m set role = 'owner' where m.org_id = target_org and m.user_id = target_user;
    -- An owner talks to every agent, so no level of theirs is kept (as accept_invitation).
    delete from public.agent_access x where x.org_id = target_org and x.user_id = target_user;
    return;
  end if;

  if public.is_own_space(target_org, target_user) then
    raise exception 'a personal space is always its person''s' using errcode = '55000';
  end if;
  heir := case when target_user = auth.uid() then public.next_owner(target_org, target_user) else auth.uid() end;
  if heir is null then
    raise exception 'an organisation needs an owner' using errcode = '55000';
  end if;
  perform public.lock_agent_chains(target_org);
  update public.memberships m set role = 'member' where m.org_id = target_org and m.user_id = target_user;
  -- The agents they can no longer look after (hidden from them, or with a helper they can't talk to) pass to an owner.
  update public.agents a set reports_to = heir
  where a.org_id = target_org and a.reports_to = target_user
    and (public.agent_level_for(a.id, target_user) = 'none' or not public.helpers_reach(a.id, target_user));
end;
$$;

revoke execute on function public.remove_member(uuid, uuid) from public, anon;
revoke execute on function public.leave_organization(uuid) from public, anon;
revoke execute on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.leave_organization(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;

-- Asked of a person, readable by them alone, and only while they are in the organisation.
drop policy "people read the hand-offs asked of them" on public.browser_handoffs;
create policy "people read the hand-offs asked of them"
  on public.browser_handoffs for select to authenticated
  using (person_id = (select auth.uid()) and public.is_member(org_id));

-- What they wrote is the organisation's once they leave: no longer theirs to edit or delete. As they were
-- (20261128930000_chat_actions.sql and later), with that check.
create or replace FUNCTION public.edit_message(target_message uuid, body text)
 RETURNS messages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.messages;
  clean text := trim(body);
begin
  select * into m from public.messages x where x.id = target_message;
  if not found or m.author_kind <> 'person' or m.author_user is distinct from auth.uid() or m.deleted_at is not null
     or public.thread_level(m.thread_id) = 'none' then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from jsonb_array_elements(m.parts) p where p->>'type' = 'voice') then
    raise exception 'a voice note cannot be edited' using errcode = '22023';
  end if;
  if m.created_at < now() - interval '15 minutes' then
    raise exception 'too late to edit' using errcode = '22023';
  end if;
  if nullif(clean, '') is null or length(clean) > 8000 then
    raise exception 'a message of up to 8000 characters is required' using errcode = '22023';
  end if;
  update public.messages x
  set parts = coalesce((select jsonb_agg(p) from jsonb_array_elements(x.parts) p where p->>'type' <> 'text'), '[]'::jsonb)
              || jsonb_build_array(jsonb_build_object('type', 'text', 'text', clean)),
      edited_at = now()
  where x.id = m.id
  returning * into m;
  return m;
end;
$function$
;
create or replace FUNCTION public.delete_message_of(target_message uuid, member uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.messages;
  stored text;
begin
  select * into m from public.messages x where x.id = target_message;
  if not found or m.author_kind <> 'person' or m.author_user is distinct from member or m.deleted_at is not null
     or public.thread_level_for(m.thread_id, member) = 'none' then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  select coalesce(
           case when p->>'type' = 'voice' then 'voice-notes:' || (p->>'path') end,
           case when p->>'type' = 'document' then 'documents:' || (p->>'path') end)
    into stored
  from jsonb_array_elements(m.parts) p
  where p->>'type' in ('voice', 'document')
  limit 1;
  update public.messages set parts = '[]'::jsonb, deleted_at = now() where id = m.id;
  delete from public.message_reactions where message_id = m.id;
  update public.threads set pinned_message = null where pinned_message = m.id;
  return stored;
end;
$function$
;
