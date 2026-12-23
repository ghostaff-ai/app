-- Deleting an account (docs/plans/ongoing/leave-and-export.md, slice 4; Álvaro 2026-12-23): a person asks for it after
-- signing in again, can bring it back for 30 days, and then it is deleted for good (apps/engine/src/purge.ts).
--
-- - Asking leaves every organisation there and then, as leaving does, and closes those they are alone in, to be deleted
--   the same day. While it waits the person belongs to nothing and can join or make nothing.
-- - On the day their photo, sign-in, devices and settings go, and their name in the chats becomes «Antiguo miembro».
--   What they decided keeps their name: whether it may is for the lawyer, and one line in names_kept changes it.

-- What each person answered in a tray where all answer went with them, while every other answer stays: it lets go too.
alter table public.tray_item_answers alter column answered_by drop not null;
alter table public.tray_item_answers drop constraint tray_item_answers_answered_by_fkey;
alter table public.tray_item_answers add constraint tray_item_answers_answered_by_fkey
  foreign key (answered_by) references auth.users (id) on delete set null;

create table public.account_closings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  closed_at timestamptz not null,
  -- The day it is deleted.
  closes_on timestamptz not null,
  -- When its deletion began: from then on it can't be brought back.
  started_at timestamptz,
  -- Whoever is deleting it now holds it until then, and one that failed waits its turn behind the rest.
  leased_until timestamptz,
  tried_at timestamptz,
  -- The spaces closed with it, and their personal space that another owner has: what bringing it back gives back.
  closed_orgs uuid[] not null default '{}',
  left_space uuid
);

create index account_closings_day on public.account_closings (closes_on);

alter table public.account_closings enable row level security;
revoke all on public.account_closings from anon, authenticated;

/** The day the caller's account is deleted; null when it isn't being. */
create function public.my_account_closing()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select c.closes_on from public.account_closings c where c.user_id = auth.uid();
$$;

/** Whoever is deleting their account joins and makes nothing: they could own something nobody would own on the day. */
create function public.refuse_account_closing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Waits for one being asked for right now (start_account_closing locks the same row).
  perform 1 from auth.users u where u.id = new.user_id for share;
  if exists (select 1 from public.account_closings c where c.user_id = new.user_id) then
    raise exception 'this account is being deleted' using errcode = '55000';
  end if;
  return new;
end;
$$;

revoke execute on function public.refuse_account_closing() from public, anon, authenticated;

create trigger memberships_refuse_account_closing before insert on public.memberships
  for each row execute function public.refuse_account_closing();

/**
 * As it was (20261223671000_close_organisation.sql), without whoever is deleting their account: they don't keep the
 * others out of their organisation, and the accounts they connected leave it.
 */
create or replace function public.put_back(target_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.account_closings a where a.user_id = auth.uid()) then
    raise exception 'this account is being deleted' using errcode = '55000';
  end if;
  insert into public.connection_exits (connection_id, org_id, left_by)
  select c.id, c.org_id, c.connected_by from public.connections c
  join public.closing_members m on m.org_id = c.org_id and m.user_id = c.connected_by
  join public.account_closings a on a.user_id = m.user_id
  where c.org_id = target_org and c.kind in ('ai', 'account')
  on conflict (connection_id) do update set left_by = excluded.left_by, queued_at = now();
  delete from public.closing_members c using public.account_closings a where c.org_id = target_org and a.user_id = c.user_id;

  update public.organizations x set closes_on = null, closed_by = null where x.id = target_org;
  insert into public.memberships (org_id, user_id, role, display_name, created_at)
  select c.org_id, c.user_id, c.role, c.display_name, c.created_at from public.closing_members c where c.org_id = target_org;
  update public.agents a set reports_to = c.user_id
  from public.closing_members c
  where c.org_id = target_org and a.id = any (c.agents) and a.org_id = target_org and a.reports_to is null and a.reports_to_agent is null;
  update public.plan_tasks t set person_id = c.user_id
  from public.closing_members c
  where c.org_id = target_org and t.id = any (c.tasks) and t.org_id = target_org and t.person_id is null and t.owner_kind = 'person';
  delete from public.closing_members c where c.org_id = target_org;
end;
$$;

/** The closing itself. Refused, naming them, while the person is the only owner of a space with others in it. */
create function public.start_account_closing(person uuid, closed timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  heir uuid;
  held text[] := '{}';
  alone uuid[] := '{}';
  own_space uuid;
begin
  -- Holds back whoever would add them somewhere (refuse_account_closing), not a row that only points at them.
  perform 1 from auth.users u where u.id = person for no key update;
  if not found or exists (select 1 from public.account_closings c where c.user_id = person) then
    raise exception 'no account to close' using errcode = '55000';
  end if;

  -- Each held as leave_organization and the rest hold it, so its owners don't change underneath.
  for m in select o.id, o.name, o.kind, o.created_by from public.organizations o
           where exists (select 1 from public.memberships x where x.org_id = o.id and x.user_id = person)
           order by o.id for no key update of o loop
    -- Asked again now that it is held: an owner may have closed it, or taken them out, while this waited for it.
    continue when not exists (select 1 from public.memberships x where x.org_id = m.id and x.user_id = person);
    if not exists (select 1 from public.memberships x where x.org_id = m.id and x.user_id <> person) then
      alone := alone || m.id;
    elsif public.next_owner(m.id, person) is null then
      held := held || m.name;
    end if;
  end loop;
  if cardinality(held) > 0 then
    raise exception 'the only owner of a space with others in it' using errcode = '55000', detail = to_json(held)::text;
  end if;

  for m in select o.id, o.kind, o.created_by from public.organizations o
           join public.memberships x on x.org_id = o.id and x.user_id = person order by o.id loop
    if m.id = any (alone) then
      -- As close_organization holds it; and again whether they are alone, as someone may have joined since the look.
      perform 1 from public.organizations o where o.id = m.id for update;
      if exists (select 1 from public.memberships x where x.org_id = m.id and x.user_id <> person) then
        raise exception 'someone has just joined one of their spaces' using errcode = '55000', detail = '[]';
      end if;
      perform public.start_closing(m.id, person, closed);
    else
      heir := public.next_owner(m.id, person);
      perform public.end_membership(m.id, person, heir);
      if m.kind = 'personal' and m.created_by = person then
        own_space := m.id;
      end if;
    end if;
  end loop;

  -- One already closing that another owner may bring back comes back without them, and their accounts leave it.
  for m in select c.org_id, o.kind, o.created_by from public.closing_members c join public.organizations o on o.id = c.org_id
           where c.user_id = person and not (c.org_id = any (alone))
             and exists (select 1 from public.closing_members x where x.org_id = c.org_id and x.user_id <> person and x.role = 'owner') loop
    insert into public.connection_exits (connection_id, org_id, left_by)
    select c.id, c.org_id, person from public.connections c
    where c.org_id = m.org_id and c.connected_by = person and c.kind in ('ai', 'account')
    on conflict (connection_id) do update set left_by = excluded.left_by, queued_at = now();
    delete from public.closing_members c where c.org_id = m.org_id and c.user_id = person;
    if m.kind = 'personal' and m.created_by = person then
      own_space := m.org_id;
    end if;
  end loop;

  insert into public.account_closings (user_id, closed_at, closes_on, closed_orgs, left_space)
  values (person, closed, closed + interval '30 days', alone, own_space);
  return closed + interval '30 days';
end;
$$;

revoke execute on function public.start_account_closing(uuid, timestamptz) from public, anon, authenticated;

/**
 * Deletes the caller's account in 30 days. Only right after signing in, with a code or with Google or Apple: a phone
 * left unlocked is not enough, nor a tool of theirs they let in (and no password opens a session: 20261223650000).
 * Returns the day.
 */
create function public.delete_my_account()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  -- `amr` is when and how this session was signed in, and refreshing it doesn't change it. Without it: no.
  if auth.jwt() ? 'client_id' or not exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) a
    where a ->> 'method' in ('otp', 'oauth') and jsonb_typeof(a -> 'timestamp') = 'number' and to_timestamp((a ->> 'timestamp')::double precision) > now() - interval '10 minutes'
  ) then
    raise exception 'sign in again first' using errcode = '42501', hint = 'reauthenticate';
  end if;
  return public.start_account_closing(auth.uid(), now());
end;
$$;

/**
 * Brings the caller's account back, with the spaces they were alone in. The others invite them again. Returns the names
 * of those whose deletion had begun, or null for one already gone: they don't come back, and hold nothing else up.
 */
create function public.keep_my_account()
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.account_closings;
  o record;
  lost text[] := '{}';
begin
  select * into c from public.account_closings x where x.user_id = auth.uid() for update;
  if not found then
    raise exception 'this account is not being deleted' using errcode = '55000';
  end if;
  if c.started_at is not null then
    raise exception 'it is being deleted already' using errcode = '55000';
  end if;
  delete from public.account_closings x where x.user_id = auth.uid();
  for o in select x.id, x.name, x.closes_on from public.organizations x
           where x.id = any (c.closed_orgs) or (x.id = c.left_space and x.created_by = auth.uid())
           order by x.id for no key update loop
    -- The same row, locked: begin_closing can't have started and not be seen here.
    if exists (select 1 from public.organisation_closings s where s.org_id = o.id and s.finished_at is null) then
      lost := lost || o.name;
    elsif o.id = any (c.closed_orgs) then
      -- Still theirs: another owner may have brought it back without them and closed it since.
      if o.closes_on is not null and exists (select 1 from public.closing_members m where m.org_id = o.id and m.user_id = auth.uid()) then
        perform public.put_back(o.id);
      end if;
    -- Their own personal space is theirs again, or theirs to bring back while another owner has it closing.
    elsif o.closes_on is null then
      insert into public.memberships (org_id, user_id, role, display_name)
      values (o.id, auth.uid(), 'owner', coalesce((select p.full_name from public.profiles p where p.user_id = auth.uid()), 'Yo'))
      on conflict do nothing;
    else
      insert into public.closing_members (org_id, user_id, role, display_name, created_at)
      values (o.id, auth.uid(), 'owner', coalesce((select p.full_name from public.profiles p where p.user_id = auth.uid()), 'Yo'), now())
      on conflict do nothing;
    end if;
  end loop;
  return lost || array(select null::text from unnest(c.closed_orgs) g where not exists (select 1 from public.organizations x where x.id = g));
end;
$$;

revoke execute on function public.my_account_closing() from public, anon;
revoke execute on function public.delete_my_account() from public, anon;
revoke execute on function public.keep_my_account() from public, anon;
grant execute on function public.my_account_closing() to authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.keep_my_account() to authenticated;

-- The deletion, the engine's alone (apps/engine/src/purge.ts) ---------------------------------------------------------

/** The next account to delete, or none: its day come by the database's own clock, or its deletion cut half way. The caller's alone for 15 minutes, as begin_closing. */
create function public.begin_account_closing()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid;
begin
  select c.user_id into person from public.account_closings c
  where c.closes_on <= now() and (c.leased_until is null or c.leased_until <= now())
    and not exists (select 1 from public.memberships m where m.user_id = c.user_id)
  order by c.tried_at nulls first, c.closes_on limit 1 for update skip locked;
  if person is not null then
    update public.account_closings c set started_at = coalesce(c.started_at, now()), tried_at = now(), leased_until = now() + interval '15 minutes' where c.user_id = person;
  end if;
  return person;
end;
$$;

revoke execute on function public.begin_account_closing() from public, anon, authenticated;
grant execute on function public.begin_account_closing() to service_role;

/** Up to 100 of a person's photos, the only files kept by person (apps/engine/src/avatars.ts). */
create function public.account_photos(person uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name from storage.objects o
  where person is not null and o.bucket_id = 'avatars' and starts_with(o.name, person::text || '/')
  order by o.name limit 100;
$$;

revoke execute on function public.account_photos(uuid) from public, anon, authenticated;
grant execute on function public.account_photos(uuid) to service_role;

/**
 * Every place that keeps a member's name beside who they were, and whether it stays once their account is deleted.
 * THE ONE PLACE to change it: `false` turns the name into «Antiguo miembro» there too, for accounts deleted from then
 * on. leaving_inventory.test.sql holds it against every column that keeps a member's name.
 */
create function public.names_kept()
returns table (tbl text, who text, name text, stays boolean)
language sql
immutable
set search_path = ''
as $$
  values
    -- What someone decided or approved, signed (decision 3; the legal review may change it).
    ('decisions', 'answered_by', 'answered_by_name', true),
    ('answers', 'answered_by', 'answered_by_name', true),
    ('tray_items', 'answered_by', 'answered_by_name', true),
    ('tray_item_answers', 'answered_by', 'answered_by_name', true),
    ('agent_actions', 'decided_by', 'decided_by_name', true),
    ('agent_actions', 'undone_by', 'undone_by_name', true),
    -- The rest.
    ('messages', 'author_user', 'author_name', false),
    ('invitations', 'invited_by', 'invited_by_name', false),
    ('collection_items', 'moved_by', 'moved_by_name', false),
    ('connections', 'connected_by', 'connected_by_name', false),
    ('connector_requests', 'requested_by', 'requested_by_name', false),
    ('org_secrets', 'stored_by', 'stored_by_name', false),
    ('org_secrets', 'pending_by', 'pending_by_name', false),
    ('external_parties', 'added_by', 'added_by_name', false);
$$;

revoke execute on function public.names_kept() from public, anon, authenticated;

/**
 * The last step: their names, the invitations to their address, Supabase Auth's own traces of it, and their row with
 * everything that hangs from it, together. Refused before its day, once brought back, or while a photo is left.
 */
create function public.finish_account_closing(person uuid)
returns void
language plpgsql
security definer
set search_path = ''
set statement_timeout = '10min'
as $$
declare
  c public.account_closings;
  address text;
  theirs text[];
  cards text[];
  n record;
begin
  select * into c from public.account_closings x where x.user_id = person for update;
  if not found or c.started_at is null or c.closes_on > now()
     or exists (select 1 from public.memberships m where m.user_id = person) then
    raise exception 'this account is not to be deleted' using errcode = '55000';
  end if;
  if exists (select 1 from public.account_photos(person)) then
    raise exception 'it still has photos' using errcode = '55000';
  end if;
  select lower(u.email) into address from auth.users u where u.id = person;

  -- Names copied into the messages: whom a reply quotes, whom an agent asked to take over its browser, and who finished
  -- a guide or gave an account. Who decided on a card keeps theirs, as in names_kept.
  select coalesce(array_agg(q.id::text), '{}') into theirs from public.messages q where q.author_user = person;
  select coalesce(array_agg(x.id::text), '{}') into cards from (
    select g.id from public.guides g where g.completed_by = person union all select a.id from public.account_asks a where a.done_by = person) x;
  update public.messages m set parts = (
    select jsonb_agg(case
      when p->>'type' = 'quote' and p->>'messageId' = any (theirs) then jsonb_set(p, '{authorName}', '"Antiguo miembro"')
      when p->>'type' = 'navegador' and p->>'personId' = person::text then jsonb_set(p, '{personName}', '"Antiguo miembro"')
      when p ? 'doneBy' and coalesce(p->>'guideId', p->>'askId') = any (cards) then jsonb_set(p, '{doneBy}', '"Antiguo miembro"')
      else p end order by i)
    from jsonb_array_elements(m.parts) with ordinality x(p, i))
  where m.org_id in (select b.org_id from public.browser_handoffs b where b.person_id = person
                     union select q.org_id from public.messages q where q.author_user = person
                     union select g.org_id from public.guides g where g.completed_by = person
                     union select a.org_id from public.account_asks a where a.done_by = person)
    and exists (select 1 from jsonb_array_elements(m.parts) p
                where (p->>'type' = 'quote' and p->>'messageId' = any (theirs))
                   or (p->>'type' = 'navegador' and p->>'personId' = person::text)
                   or (p ? 'doneBy' and coalesce(p->>'guideId', p->>'askId') = any (cards)));

  for n in select * from public.names_kept() k where not k.stays loop
    execute format('update public.%I set %I = %L where %I = $1 and %I is not null', n.tbl, n.name, 'Antiguo miembro', n.who, n.name) using person;
  end loop;

  -- What they measured of themselves, where their personal space stays for others.
  delete from health.records x using public.organizations o where o.id = x.org_id and o.kind = 'personal' and o.created_by = person;
  delete from health.metrics x using public.organizations o where o.id = x.org_id and o.kind = 'personal' and o.created_by = person;
  delete from health.sources x using public.organizations o where o.id = x.org_id and o.kind = 'personal' and o.created_by = person;

  delete from public.product_events e where e.actor = public.usage_actor(person);
  delete from public.invitations i where address is not null and lower(i.email) = address;
  delete from auth.flow_state f where f.user_id = person;
  delete from auth.audit_log_entries a
  where a.payload->>'actor_id' = person::text or a.payload->'traits'->>'user_id' = person::text
     or (address is not null and lower(address) in (lower(a.payload->>'actor_username'), lower(a.payload->'traits'->>'user_email')));
  delete from auth.users u where u.id = person;
end;
$$;

revoke execute on function public.finish_account_closing(uuid) from public, anon, authenticated;
grant execute on function public.finish_account_closing(uuid) to service_role;

/** After a backup is restored: an account whose deletion had begun is closed again as of then, as close_again_after_restore. */
create function public.close_account_again_after_restore(person uuid, closed timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if closed is null or closed > now() - interval '30 days' then
    raise exception 'its 30 days had not passed' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = person) then
    return false;
  end if;
  if exists (select 1 from public.account_closings c where c.user_id = person) then
    update public.account_closings c set closes_on = closed + interval '30 days' where c.user_id = person;
  else
    perform public.start_account_closing(person, closed);
  end if;
  return true;
end;
$$;

revoke execute on function public.close_account_again_after_restore(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.close_account_again_after_restore(uuid, timestamptz) to service_role;

/** As delay_closings_after_restore: an account closing in the backup with no slip may have been brought back since. */
create function public.delay_account_closings_after_restore(begun uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  moved integer;
begin
  if begun is null then
    raise exception 'say which had begun, none included' using errcode = '22023';
  end if;
  update public.account_closings c set closes_on = now() + interval '30 days'
  where c.started_at is null and not (c.user_id = any (begun));
  get diagnostics moved = row_count;
  return moved;
end;
$$;

revoke execute on function public.delay_account_closings_after_restore(uuid[]) from public, anon, authenticated;
grant execute on function public.delay_account_closings_after_restore(uuid[]) to service_role;
