-- Closing an organisation (docs/plans/ongoing/leave-and-export.md, slice 3; Álvaro 2026-12-23): any owner closes it, it
-- can be brought back for 30 days, and then it is deleted for good (apps/engine/src/purge.ts).
--
-- - A closing organisation has no members. close_organization moves them to closing_members, so everything that asks
--   who belongs to it (row-level security, every function, the engine's routes, pushes) already says no, and so will
--   whatever is written later: nothing new has to remember to ask whether it is closing. reopen_organization puts them
--   back, with the agents and tasks that were theirs.
-- - Nothing starts in it: what the tick takes on its own (timetables, wakes, digests, syncs…) leaves it out, and as the
--   wall behind that, no message or run can be written there.
-- - Its owners keep three things, each through a function: the date (my_closing_organizations), bringing it back, and
--   the export.
-- - organisation_closings is the slip: the ids, the dates and how much was deleted, with no name and no content. It
--   outlives the organisation, so a deletion cut half way is found and finished, and what was deleted can be shown.

alter table public.organizations
  -- The day it is deleted; null while it is open.
  add column closes_on timestamptz,
  add column closed_by uuid references auth.users (id) on delete set null;

create index organizations_closing on public.organizations (closes_on) where closes_on is not null;

create table public.closing_members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null,
  display_name text not null,
  created_at timestamptz not null,
  -- The agents that answered to them and the tasks that were theirs: leaving takes both away.
  agents uuid[] not null default '{}',
  tasks uuid[] not null default '{}',
  primary key (org_id, user_id)
);

create index closing_members_user on public.closing_members (user_id);

alter table public.closing_members enable row level security;
revoke all on public.closing_members from anon, authenticated;

create table public.organisation_closings (
  id uuid primary key default gen_random_uuid(),
  -- No foreign key: the slip outlives it.
  org_id uuid not null,
  closed_at timestamptz not null,
  -- When the deletion began, and when nothing was left.
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  -- Whoever is deleting it now holds it until then, and one that failed waits its turn behind the rest.
  leased_until timestamptz,
  tried_at timestamptz,
  -- How many of each were deleted, over every try: files, secrets, accounts. Never a name.
  counts jsonb not null default '{}'::jsonb
);

create unique index organisation_closings_open on public.organisation_closings (org_id) where finished_at is null;

alter table public.organisation_closings enable row level security;
revoke all on public.organisation_closings from anon, authenticated;

/** Whether an organisation is there and not closing. */
create function public.organisation_open(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.organizations o where o.id = target_org and o.closes_on is null);
$$;

revoke execute on function public.organisation_open(uuid) from public, anon, authenticated;
grant execute on function public.organisation_open(uuid) to service_role;

/** Whether the caller owns it, open or closing. */
create function public.owns_closing(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.closing_members c where c.org_id = target_org and c.user_id = auth.uid() and c.role = 'owner');
$$;

revoke execute on function public.owns_closing(uuid) from public, anon, authenticated;

/**
 * Nobody joins, nothing is said and nothing runs in an organisation that is closing. The lock is the one the row's
 * foreign key takes anyway, taken before looking: who closes (`for update`) and who writes wait for each other, so
 * nothing slips in while the closing commits.
 */
create function public.refuse_while_closing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  closing timestamptz;
begin
  select o.closes_on into closing from public.organizations o where o.id = new.org_id for key share;
  if closing is not null then
    raise exception 'this organisation is closing' using errcode = '55000';
  end if;
  return new;
end;
$$;

revoke execute on function public.refuse_while_closing() from public, anon, authenticated;

create trigger memberships_refuse_while_closing before insert on public.memberships
  for each row execute function public.refuse_while_closing();
create trigger messages_refuse_while_closing before insert on public.messages
  for each row execute function public.refuse_while_closing();
create trigger agent_runs_refuse_while_closing before insert on public.agent_runs
  for each row execute function public.refuse_while_closing();

/** The closing itself, whose row the caller has locked: what runs stops, and everyone is out. */
create function public.start_closing(target_org uuid, closer uuid, closed timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  goes timestamptz := closed + interval '30 days';
begin
  -- What was running, or being written, ends here: the runner's calls are refused from now on (a run must be running).
  update public.messages m set state = 'done', stopped_at = now(), finished_at = now(), retry_at = null
  where m.org_id = target_org and m.state = 'working';
  update public.agent_runs r set state = 'failed', finished_at = now(), resume_at = null, ending = 'organisation_closing'
  where r.org_id = target_org and r.state = 'running';
  update public.push_outbox p set outcome = 'stale', sent_at = now() where p.org_id = target_org and p.sent_at is null;

  insert into public.closing_members (org_id, user_id, role, display_name, created_at, agents, tasks)
  select m.org_id, m.user_id, m.role, m.display_name, m.created_at,
         coalesce((select array_agg(a.id) from public.agents a where a.org_id = m.org_id and a.reports_to = m.user_id), '{}'),
         coalesce((select array_agg(t.id) from public.plan_tasks t where t.org_id = m.org_id and t.person_id = m.user_id), '{}')
  from public.memberships m where m.org_id = target_org;
  delete from public.memberships m where m.org_id = target_org;
  update public.organizations o set closes_on = goes, closed_by = closer where o.id = target_org;
  return goes;
end;
$$;

revoke execute on function public.start_closing(uuid, uuid, timestamptz) from public, anon, authenticated;

/**
 * Closes an organisation in 30 days: an owner, typing its name. Everyone is out and what was running stops at once.
 * Returns the day it is deleted.
 */
create function public.close_organization(target_org uuid, typed_name text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.organizations;
  who text;
  goes timestamptz;
begin
  select * into o from public.organizations x where x.id = target_org for update;
  if o.id is null or not public.is_owner(target_org) then
    raise exception 'only an owner closes the organisation' using errcode = '42501';
  end if;
  if typed_name is null or lower(trim(typed_name)) <> lower(trim(o.name)) then
    raise exception 'type its name to close it' using errcode = '22023';
  end if;
  select m.display_name into who from public.memberships m where m.org_id = target_org and m.user_id = auth.uid();

  goes := public.start_closing(target_org, auth.uid(), now());

  -- The other owners, on their phones whatever they muted: it is their organisation, and theirs to bring back.
  insert into public.push_outbox (user_id, org_id, kind, title, body, data, collapse_id)
  select c.user_id, target_org, 'notice', o.name, who || ' ha cerrado ' || o.name || '. Puedes recuperarla durante 30 días.',
         jsonb_build_object('kind', 'notice', 'route', '/'), 'closing:' || target_org
  from public.closing_members c
  where c.org_id = target_org and c.role = 'owner' and c.user_id <> auth.uid()
  on conflict (user_id, collapse_id) where kind = 'notice' do update
    set body = excluded.body, created_at = now(), sent_at = null, claimed_at = null, outcome = null, attempts = 0;
  return goes;
end;
$$;

/** Opens a closing organisation again as it was, whoever asks: its callers lock its row and check that they may and that its deletion has not begun. */
create function public.put_back(target_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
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
revoke execute on function public.put_back(uuid) from public, anon, authenticated;

/** Brings an organisation back as it was: any of its owners, until the day its deletion begins. */
create function public.reopen_organization(target_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.organizations x where x.id = target_org and x.closes_on is not null for no key update;
  if not found or not public.owns_closing(target_org) then
    raise exception 'only an owner brings the organisation back' using errcode = '42501';
  end if;
  -- The same row, locked: begin_closing can't have started and not be seen here.
  if exists (select 1 from public.organisation_closings c where c.org_id = target_org and c.finished_at is null) then
    raise exception 'it is being deleted already' using errcode = '55000';
  end if;
  perform public.put_back(target_org);
end;
$$;

/** The organisations closing that the caller belonged to: when each goes, and whether they may bring it back. */
create function public.my_closing_organizations()
returns table (id uuid, name text, kind text, logo_path text, closes_on timestamptz, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.kind, o.logo_path, o.closes_on, c.role
  from public.closing_members c join public.organizations o on o.id = c.org_id
  where c.user_id = auth.uid() and o.closes_on is not null
  order by o.closes_on, o.name;
$$;

revoke execute on function public.close_organization(uuid, text) from public, anon;
revoke execute on function public.reopen_organization(uuid) from public, anon;
revoke execute on function public.my_closing_organizations() from public, anon;
grant execute on function public.close_organization(uuid, text) to authenticated;
grant execute on function public.reopen_organization(uuid) to authenticated;
grant execute on function public.my_closing_organizations() to authenticated;

-- The deletion, the engine's alone (apps/engine/src/purge.ts) ---------------------------------------------------------

/** What two tries deleted, added up. */
create function public.added_counts(a jsonb, b jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k, coalesce((a ->> k)::bigint, 0) + coalesce((b ->> k)::bigint, 0)), '{}'::jsonb)
  from (select jsonb_object_keys(coalesce(a, '{}')) union select jsonb_object_keys(coalesce(b, '{}'))) x(k);
$$;

revoke execute on function public.added_counts(jsonb, jsonb) from public, anon, authenticated;

/**
 * The next organisation to delete, or none: one whose day has come, or one whose deletion was cut half way. Its slip
 * is written before anything is touched, with its row locked, so nobody brings it back from then on. The day is read
 * from the database's own clock and never given: no caller can delete early. It is the caller's alone for 15 minutes
 * (the longest a tick lasts), renewed at each step; the ones never tried go first, so one that fails holds up no other.
 */
create function public.begin_closing()
returns table (slip uuid, org_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  o public.organizations;
  s public.organisation_closings;
begin
  select x.* into o from public.organizations x
  left join public.organisation_closings c on c.org_id = x.id and c.finished_at is null
  where x.closes_on <= now() and (c.leased_until is null or c.leased_until <= now())
  order by c.tried_at nulls first, x.closes_on limit 1 for no key update of x skip locked;
  if o.id is null then
    return;
  end if;
  insert into public.organisation_closings as c (org_id, closed_at, tried_at, leased_until)
  values (o.id, o.closes_on - interval '30 days', now(), now() + interval '15 minutes')
  on conflict (org_id) where finished_at is null do update set tried_at = now(), leased_until = now() + interval '15 minutes'
    -- Taken by another tick between the look and the lock.
    where c.leased_until is null or c.leased_until <= now()
  returning * into s;
  if s.id is not null then
    return query select s.id, o.id;
  end if;
end;
$$;

revoke execute on function public.begin_closing() from public, anon, authenticated;
grant execute on function public.begin_closing() to service_role;

/**
 * Whether a slip still says to delete that organisation: asked again before each step. It keeps the slip the caller's
 * for 15 minutes more, and adds what the step before deleted.
 */
create function public.closing_stands(target_slip uuid, target_org uuid, deleted jsonb default '{}')
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.organisation_closings c
  set leased_until = now() + interval '15 minutes', counts = public.added_counts(c.counts, deleted)
  where c.id = target_slip and c.org_id = target_org and c.finished_at is null
    and exists (select 1 from public.organizations o where o.id = target_org and o.closes_on <= now())
    and not exists (select 1 from public.memberships m where m.org_id = target_org);
  return found;
end;
$$;

revoke execute on function public.closing_stands(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.closing_stands(uuid, uuid, jsonb) to service_role;

/**
 * The last step: the organisation's row and everything with it, and the slip done, together. Refused while the slip
 * doesn't stand, or while a file of its is left, which nothing would lead to any more.
 */
create function public.finish_closing(target_slip uuid, target_org uuid, deleted jsonb)
returns void
language plpgsql
security definer
set search_path = ''
-- A long life takes longer to delete than a request is given; PostgREST applies it to the whole call.
set statement_timeout = '10min'
as $$
begin
  perform 1 from public.organizations o where o.id = target_org for update;
  if not found or not public.closing_stands(target_slip, target_org, deleted) then
    raise exception 'this organisation is not to be deleted' using errcode = '55000';
  end if;
  if exists (select 1 from public.organisation_objects(target_org)) then
    raise exception 'it still has files' using errcode = '55000';
  end if;
  delete from public.organizations o where o.id = target_org;
  update public.organisation_closings c set finished_at = now(), leased_until = null where c.id = target_slip;
end;
$$;

revoke execute on function public.finish_closing(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finish_closing(uuid, uuid, jsonb) to service_role;

/**
 * After the database is restored from a backup: an organisation whose deletion had begun, by the slip kept outside the
 * database (scripts/close-again-after-restore.sh), is closed again as of the day it was, so the tick deletes it again.
 * False when it isn't there. Only for a closing whose 30 days had already passed.
 */
create function public.close_again_after_restore(target_org uuid, closed timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.organizations;
begin
  if closed is null or closed > now() - interval '30 days' then
    raise exception 'its 30 days had not passed' using errcode = '22023';
  end if;
  select * into o from public.organizations x where x.id = target_org for update;
  if o.id is null then
    return false;
  end if;
  if o.closes_on is null then
    perform public.start_closing(target_org, null, closed);
  else
    update public.organizations x set closes_on = closed + interval '30 days' where x.id = target_org;
  end if;
  return true;
end;
$$;

revoke execute on function public.close_again_after_restore(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.close_again_after_restore(uuid, timestamptz) to service_role;

/**
 * The other half of a restore: one that was closing in the backup and has no slip outside the database may have been
 * brought back since, and nobody would know. It gets its 30 days again. `begun`: those with a slip. How many it moved.
 */
create function public.delay_closings_after_restore(begun uuid[])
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
  update public.organizations o set closes_on = now() + interval '30 days'
  where o.closes_on is not null and not (o.id = any (begun))
    and not exists (select 1 from public.organisation_closings c where c.org_id = o.id and c.finished_at is null);
  get diagnostics moved = row_count;
  return moved;
end;
$$;

revoke execute on function public.delay_closings_after_restore(uuid[]) from public, anon, authenticated;
grant execute on function public.delay_closings_after_restore(uuid[]) to service_role;

-- What the tick takes on its own, as each was, leaving out what is closing ---------------------------------------------

create or replace function public.general_digests_due(since timestamp with time zone, until timestamp with time zone)
 RETURNS TABLE(org_id uuid, thread_id uuid, day date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct t.org_id, t.id, (m.created_at at time zone 'Europe/Madrid')::date as day
  from public.threads t
  join public.messages m on m.thread_id = t.id
  where t.kind = 'general' and public.organisation_open(t.org_id)
    and m.import_key is null
    and m.created_at >= since and m.created_at < until
    and not exists (
      select 1 from public.general_digests d
      where d.org_id = t.org_id and d.day = (m.created_at at time zone 'Europe/Madrid')::date
    )
  order by day, t.org_id;
$function$
;

create or replace function public.approved_agent_work()
 RETURNS TABLE(decision_id uuid, org_id uuid, agent_id uuid, brief text, approved_by uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.decision_id, m.org_id, m.agent_id, m.brief, a.answered_by
  from public.agent_mandates m
  join public.decisions d on d.id = m.decision_id
  join public.organizations o on o.id = m.org_id
  join public.answers a on a.source = 'decision' and a.decision_id = m.decision_id
  where m.brief is not null
    and public.agent_work_not_started(m)
    and o.runs_between_answers and o.closes_on is null
    and d.answer = 'ok'
    and d.written_back_at is not null
    and a.answer = 'ok'
    and a.answered_by is not null
    and a.undone_at is null
    and a.answered_at > now() - interval '14 days'
  order by a.answered_at;
$function$
;

create or replace function public.boss_wakes_due(max_rows integer)
 RETURNS TABLE(message_id uuid, thread_id uuid, org_id uuid, helper_id uuid, helper_name text, boss_id uuid, person uuid, person_name text, said text, recent_wakes integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where m.author_kind = 'agent' and m.author_agent = t.agent_id and public.organisation_open(m.org_id)
    and m.state = 'done' and m.ping = 'te_necesita' and m.stopped_at is null
    and m.boss_woken_at is null
    and h.reports_to_agent is not null
    and m.created_at >= h.reports_to_agent_since
    and not exists (select 1 from public.messages q where q.id = m.reply_to and q.author_kind = 'person')
  order by m.created_at
  limit max_rows;
$function$
;

create or replace function public.hand_over_outside_events()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  taken record;
  told integer := 0;
begin
  for taken in
    with lost as (
      update public.outside_events e set handed_at = now()
      where e.handed_at is null and public.organisation_open(e.org_id)
        and ((e.run_id is null and e.created_at < now() - interval '30 minutes')
             or exists (select 1 from public.agent_runs r where r.id = e.run_id and r.state = 'failed'))
      returning e.agent_id, e.sender, e.words, e.created_at
    )
    select l.agent_id, count(*)::integer as n,
           string_agg('De «' || l.sender || '»:' || E'\n' || l.words, E'\n\n' order by l.created_at) as body
    from lost l group by l.agent_id
  loop
    perform public.post_to_agent_chat(
      taken.agent_id,
      case when taken.n = 1 then 'Ha llegado esto y no he podido mirarlo. Te toca a ti:'
           else 'Han llegado ' || taken.n || ' cosas y no he podido mirarlas. Te tocan a ti:' end || E'\n\n'
        -- The level is ours: one written in the sender's words is taken out.
        || regexp_replace(taken.body, '</?(nivel|aviso)>', '', 'gi') || E'\n\n<nivel>te_necesita</nivel>'
    );
    told := told + taken.n;
  end loop;
  delete from public.outside_events e where e.created_at < now() - interval '30 days';
  return told;
end;
$function$
;

create or replace function public.queue_lesson_reviews(only_orgs text[] DEFAULT NULL::text[])
 RETURNS TABLE(org_id uuid, agent_id uuid, model text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.lesson_reviews r set state = 'dropped', finished_at = now()
  where (r.state = 'waiting' or (r.state = 'reviewing' and r.leased_until < now()))
    and (exists (select 1 from public.answers a
                 where a.id = r.answer_id and (a.answered_at < now() - interval '3 days' or a.undone_at is not null))
         or exists (select 1 from public.messages m
                    where m.id = r.message_id and (m.created_at < now() - interval '3 days' or m.deleted_at is not null)));

  insert into public.lesson_reviews (org_id, agent_id, person_id, answer_id)
  select a.org_id, a.agent_id, a.answered_by, a.id
  from public.answers a
  join public.agents g on g.id = a.agent_id and g.org_id = a.org_id
  join public.organizations o on o.id = a.org_id
  join public.memberships m on m.org_id = a.org_id and m.user_id = a.answered_by
  left join public.decisions d on d.id = a.decision_id
  where a.note is not null and trim(a.note) <> ''
    and a.answered_at >= now() - interval '3 days'
    and a.undone_at is null
    and (only_orgs is null or o.slug = any (only_orgs) or o.id::text = any (only_orgs))
    and g.runner <> 'ordago_job' and g.slug is not null
    and (a.source = 'tray' or (d.id is not null and d.kind <> 'regla' and not d.to_do))
    and not exists (select 1 from public.lesson_reviews r where r.answer_id = a.id)
    and exists (select 1 from public.agents_every_member_sees(a.org_id) v where v = a.agent_id)
  on conflict (answer_id) do nothing;

  return query
  select r.org_id, r.agent_id, g.model
  from public.lesson_reviews r
  left join public.answers a on a.id = r.answer_id
  left join public.messages m on m.id = r.message_id
  join public.agents g on g.id = r.agent_id
  join public.organizations o on o.id = r.org_id and o.closes_on is null
  where (only_orgs is null or o.slug = any (only_orgs) or o.id::text = any (only_orgs))
    and ((r.state = 'waiting' and coalesce(a.answered_at, m.created_at) <= now() - interval '30 minutes')
         or (r.state = 'reviewing' and r.leased_until < now()))
  group by r.org_id, r.agent_id, g.model
  order by min(coalesce(a.answered_at, m.created_at));
end;
$function$
;

-- An owner exports what is closing too.
create or replace function public.create_export_link(target_org uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  plain text;
begin
  if target_org is null or not (public.is_owner(target_org) or public.owns_closing(target_org)) then
    raise exception 'only an owner exports the organisation' using errcode = '42501';
  end if;
  plain := 'gex_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.export_links (org_id, person_id, token_hash)
  values (target_org, auth.uid(), encode(sha256(convert_to(plain, 'UTF8')), 'hex'))
  on conflict (org_id, person_id) do update
    set token_hash = excluded.token_hash, created_at = now(), expires_at = now() + interval '7 days', busy_until = null, last_used_at = null;
  return plain;
end;
$function$
;

create or replace function public.open_export_link(hash text, seconds integer)
 RETURNS TABLE(outcome text, link_id uuid, org_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  l public.export_links;
begin
  select * into l from public.export_links x where x.token_hash = hash for update;
  if not found or l.expires_at <= now()
     or not (exists (select 1 from public.memberships m where m.org_id = l.org_id and m.user_id = l.person_id and m.role = 'owner')
             or exists (select 1 from public.closing_members c where c.org_id = l.org_id and c.user_id = l.person_id and c.role = 'owner')) then
    return query select 'gone', null::uuid, null::uuid;
    return;
  end if;
  if l.busy_until > now() then
    return query select 'busy', null::uuid, null::uuid;
    return;
  end if;
  update public.export_links x set busy_until = now() + make_interval(secs => seconds), last_used_at = now() where x.id = l.id;
  return query select 'ok', l.id, l.org_id;
end;
$function$
;

-- A personal space that is closing is brought back, not made again.
create or replace function public.create_personal_space()
 RETURNS organizations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me public.profiles;
  o public.organizations;
begin
  select * into me from public.profiles where user_id = auth.uid();
  if not found then
    raise exception 'profile first' using errcode = '42501';
  end if;

  select * into o from public.organizations x where x.created_by = auth.uid() and x.kind = 'personal';
  if found and o.closes_on is not null then
    raise exception 'your personal space is closing: bring it back' using errcode = '55000';
  end if;
  if found then
    return o;
  end if;

  if (select count(*) from public.organizations x where x.created_by = auth.uid()) >= 10 then
    raise exception 'too many organisations' using errcode = '54000';
  end if;

  begin
    insert into public.organizations (slug, name, created_by, kind)
    values (public.slug_for('personal'), 'Personal', auth.uid(), 'personal')
    returning * into o;
  exception when unique_violation then
    -- Two taps in the same instant: the other call made it, return that one.
    select * into o from public.organizations x where x.created_by = auth.uid() and x.kind = 'personal';
    return o;
  end;

  insert into public.memberships (org_id, user_id, role, display_name)
  values (o.id, auth.uid(), 'owner', me.full_name);

  perform public.hire_main_agent(o.id);
  return o;
end;
$function$
;
