-- A person takes the agent's browser (docs/plans/ready/browser-live-view.md, slice 1): an agent with `browser` stops at a
-- login or a CAPTCHA and asks the person behind its run to drive that tab from their phone.
--
-- - browser_handoffs: one row per request, the one truth for its status and deadlines. 10 minutes to open it, then 15 of
--   control from joining, extended while the person is active, and never past 30 from joining. At most 6 per run, one
--   open at a time.
-- - Who is asked: whoever launched the run, else whoever answered the decisions that woke it (agent_runs.answered_by,
--   new here), else the person the agent answers to (agent_person: a helper's is its boss's). Never the owners in their
--   place (Jaime, 2026-12-15). Nobody, or their night (22:00 to 08:00 on their phone), and it is refused: no row, no
--   card, no push.
-- - The card: an informing message in the agent's chat with a `navegador` part, kept in step with the row; the push
--   goes to that person only, at once.
-- - The relay: a private Realtime broadcast channel `handoff:<id>` that only the hand-off's person (signed in) and the
--   runner (a token of role browser_relay naming that hand-off) may join, and only while it is open.

alter table public.agent_runs add column answered_by uuid references auth.users (id) on delete set null;

create table public.browser_handoffs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  run_id uuid not null references public.agent_runs (id) on delete cascade,
  person_id uuid not null references auth.users (id) on delete cascade,
  message_id uuid references public.messages (id) on delete set null,
  motivo text not null check (char_length(motivo) between 1 and 200),
  que_hacer text check (char_length(que_hacer) <= 500),
  status text not null default 'waiting' check (status in ('waiting', 'live', 'done', 'cancelled', 'expired')),
  reason text check (char_length(reason) <= 200),
  open_by timestamptz not null,
  joined_at timestamptz,
  control_until timestamptz,
  hard_end timestamptz,
  last_input_at timestamptz,
  runner_seen_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  constraint browser_handoffs_ended check ((status in ('waiting', 'live')) = (ended_at is null)),
  constraint browser_handoffs_joined check (status <> 'live' or (joined_at is not null and control_until <= hard_end))
);

create unique index browser_handoffs_one_open on public.browser_handoffs (run_id) where status in ('waiting', 'live');
create index browser_handoffs_run on public.browser_handoffs (run_id);
create index browser_handoffs_org on public.browser_handoffs (org_id);
create index browser_handoffs_agent on public.browser_handoffs (agent_id);
create index browser_handoffs_person on public.browser_handoffs (person_id);
create index browser_handoffs_message on public.browser_handoffs (message_id);

-- The person it asks reads it (the live view's deadlines); everything else goes through the functions below.
alter table public.browser_handoffs enable row level security;
revoke all on public.browser_handoffs from anon, authenticated;
grant select on public.browser_handoffs to authenticated;

create policy "people read the hand-offs asked of them"
  on public.browser_handoffs for select to authenticated
  using (person_id = (select auth.uid()));

-- Helpers ---------------------------------------------------------------------------------------------------------

/** The hand-off a relay channel is about, or null when the topic isn't one (as typing_thread). */
create function public.handoff_topic(topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when topic ~ '^handoff:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then substring(topic from 9)::uuid end;
$$;

/** Whether a hand-off is still waiting or live: its channel is dead once it isn't. For the relay's policies. */
create function public.handoff_is_open(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.browser_handoffs h where h.id = target and h.status in ('waiting', 'live'));
$$;

/** Whether it is night, 22:00 to 08:00, on the person's latest phone (Europe/Madrid without one, as push_hold_until). */
create function public.in_quiet_hours(person uuid, at timestamptz default now())
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  zone text;
  h integer;
begin
  select d.time_zone into zone from public.device_tokens d where d.user_id = person order by d.updated_at desc limit 1;
  begin
    h := extract(hour from at at time zone coalesce(zone, 'Europe/Madrid'))::integer;
  exception when invalid_parameter_value then
    h := extract(hour from at at time zone 'Europe/Madrid')::integer;
  end;
  return h >= 22 or h < 8;
end;
$$;

/** The card's parts, from the row: the reason in words (for an app without the button), then the `navegador` part. */
create function public.browser_handoff_parts(target uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_array(
    jsonb_build_object('type', 'text', 'text', h.motivo || E'\n\n' || 'Si no ves el botón para abrirlo, actualiza la app de Ghostaff.'),
    jsonb_build_object(
      'type', 'navegador',
      'handoffId', h.id,
      'motivo', h.motivo,
      'personId', h.person_id,
      'personName', (select m.display_name from public.memberships m where m.org_id = h.org_id and m.user_id = h.person_id),
      'status', h.status,
      'openBy', h.open_by,
      'controlUntil', h.control_until))
  from public.browser_handoffs h
  where h.id = target;
$$;

/**
 * Moves a hand-off on, with its card: `live` (joined now: 15 minutes of control, 30 at most) from `waiting`, or ended
 * (`done`, `cancelled`, `expired`, with `why`) from either. Refused (55000) for one already ended.
 */
create function public.set_browser_handoff_status(target uuid, to_status text, why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.browser_handoffs;
begin
  if to_status is null or to_status not in ('live', 'done', 'cancelled', 'expired') then
    raise exception 'a hand-off goes live or ends' using errcode = '22023';
  end if;
  update public.browser_handoffs x
  set status = to_status,
      reason = case when to_status = 'live' then x.reason else why end,
      joined_at = case when to_status = 'live' then now() else x.joined_at end,
      control_until = case when to_status = 'live' then now() + interval '15 minutes' else x.control_until end,
      hard_end = case when to_status = 'live' then now() + interval '30 minutes' else x.hard_end end,
      ended_at = case when to_status = 'live' then null else now() end
  where x.id = target
    and (x.status = 'waiting' or (x.status = 'live' and to_status <> 'live'))
  returning * into h;
  if not found then
    raise exception 'this hand-off cannot become %', to_status using errcode = '55000';
  end if;
  update public.messages m set parts = public.browser_handoff_parts(h.id) where m.id = h.message_id;
end;
$$;

-- The engine's, for the runner ------------------------------------------------------------------------------------

/**
 * The run asks its person to take the browser: `{id, openBy, tokenUntil}` (the relay token's end: 10 minutes to open,
 * 30 of control, 1 of margin), or `{refused}` with why: no_browser, nobody, quiet_hours, no_time (the run ends before
 * the longest hand-off could), too_many (6 already), one_open. Posts the card in the agent's chat and pushes that person.
 */
create function public.open_browser_handoff(target_run uuid, why text, done_means text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.agent_runs;
  a public.agents;
  chat uuid;
  person uuid;
  h public.browser_handoffs;
  msg public.messages;
begin
  -- The agent's level tags would take over the card's: they are taken out until none is left, since taking out
  -- `<niv<nivel>el>` once leaves a `<nivel>` (the agent reads pages that may be written to make it do so).
  why := coalesce(why, '');
  while why ~* '</?(nivel|aviso)>' loop
    why := regexp_replace(why, '</?(nivel|aviso)>', '', 'gi');
  end loop;
  why := trim(why);
  if char_length(why) not between 1 and 200 then
    raise exception 'a reason of 1 to 200 characters' using errcode = '22023';
  end if;
  done_means := nullif(trim(done_means), '');
  if char_length(done_means) > 500 then
    raise exception 'what done means takes 500 characters at most' using errcode = '22023';
  end if;

  select * into r from public.agent_runs x where x.id = target_run;
  if not found then
    raise exception 'run not found' using errcode = 'P0002';
  end if;
  if r.state <> 'running' then
    raise exception 'the run is not running' using errcode = '55000';
  end if;
  select * into a from public.agents x where x.id = r.agent_id;
  if not a.browser then
    return jsonb_build_object('refused', 'no_browser');
  end if;

  chat := public.agent_chat(a.id);
  person := coalesce(r.requested_by, r.answered_by, public.agent_person(a.id));
  if person is null or public.thread_level_for(chat, person) = 'none' then
    return jsonb_build_object('refused', 'nobody');
  end if;
  if public.in_quiet_hours(person) then
    return jsonb_build_object('refused', 'quiet_hours');
  end if;
  -- deadline_at is the job's own timeout plus the engine's margin for a late start (DEADLINE_MARGIN_SECONDS in
  -- apps/engine/src/runner.ts, 15 minutes): the job itself stops that much earlier.
  if r.deadline_at - interval '15 minutes' < now() + interval '41 minutes' then
    return jsonb_build_object('refused', 'no_time');
  end if;
  if (select count(*) from public.browser_handoffs x where x.run_id = r.id) >= 6 then
    return jsonb_build_object('refused', 'too_many');
  end if;

  begin
    insert into public.browser_handoffs (org_id, agent_id, run_id, person_id, motivo, que_hacer, open_by, runner_seen_at)
    values (a.org_id, a.id, r.id, person, why, done_means, now() + interval '10 minutes', now())
    returning * into h;
  exception when unique_violation then
    return jsonb_build_object('refused', 'one_open');
  end;

  -- As post_to_agent_chat, informing: messages_notify pushes no follower for it.
  insert into public.messages (thread_id, org_id, author_kind, author_agent, author_name, parts, state, finished_at, ping)
  values (chat, a.org_id, 'agent', a.id, a.name, public.browser_handoff_parts(h.id), 'done', clock_timestamp(), 'informa')
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = chat;
  update public.browser_handoffs x set message_id = msg.id where x.id = h.id;

  -- Only names and ids travel. Never held for the morning: the night was refused above.
  insert into public.push_outbox (user_id, org_id, kind, thread_id, message_id, title, body, data, collapse_id)
  select person, a.org_id, 'reply', chat, msg.id, a.name, 'Te necesita',
         jsonb_build_object('kind', 'reply', 'orgId', a.org_id, 'route', '/navegador/' || h.id),
         chat::text
  where exists (select 1 from public.device_tokens d where d.user_id = person)
    and public.wants_push(person, a.org_id, a.id, 'reply')
  on conflict do nothing;

  return jsonb_build_object('id', h.id, 'openBy', h.open_by, 'tokenUntil', now() + interval '41 minutes');
end;
$$;

/**
 * The runner's poll (every few seconds): the hand-off's status and reason. Past its deadline it expires here; `active`
 * (an input since the last poll) keeps two minutes of control ahead, never shortening the window nor passing hard_end.
 */
create function public.poll_browser_handoff(target uuid, target_run uuid, active boolean)
returns table (status text, reason text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.browser_handoffs;
  until timestamptz;
begin
  select * into h from public.browser_handoffs x where x.id = target and x.run_id = target_run for update;
  if not found then
    raise exception 'no such hand-off in this run' using errcode = 'P0002';
  end if;

  if (h.status = 'waiting' and h.open_by < now()) or (h.status = 'live' and h.control_until < now()) then
    perform public.set_browser_handoff_status(h.id, 'expired', null);
  elsif h.status in ('waiting', 'live') then
    until := case when h.status = 'live' and active
      then least(h.hard_end, greatest(h.control_until, now() + interval '2 minutes'))
      else h.control_until end;
    update public.browser_handoffs x
    set runner_seen_at = now(),
        last_input_at = case when h.status = 'live' and active then now() else x.last_input_at end,
        control_until = until
    where x.id = h.id;
    if until is distinct from h.control_until then
      update public.messages m set parts = public.browser_handoff_parts(h.id) where m.id = h.message_id;
    end if;
  end if;

  return query select x.status, x.reason from public.browser_handoffs x where x.id = h.id;
end;
$$;

/** The runner is done with a hand-off (its tool returned, or the run is ending): one still open expires. */
create function public.close_browser_handoff(target uuid, target_run uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.browser_handoffs;
begin
  select * into h from public.browser_handoffs x where x.id = target and x.run_id = target_run for update;
  if not found then
    raise exception 'no such hand-off in this run' using errcode = 'P0002';
  end if;
  if h.status in ('waiting', 'live') then
    perform public.set_browser_handoff_status(h.id, 'expired', null);
  end if;
end;
$$;

/**
 * The tick's: expires each open hand-off past its deadline, whose run is no longer running, or whose runner stopped
 * polling a minute ago (it crashed or hit its timeout). How many.
 */
create function public.expire_browser_handoffs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  stale uuid;
  closed integer := 0;
begin
  for stale in
    select h.id
    from public.browser_handoffs h
    join public.agent_runs r on r.id = h.run_id
    where h.status in ('waiting', 'live')
      and (r.state <> 'running'
           or h.runner_seen_at < now() - interval '1 minute'
           or (h.status = 'waiting' and h.open_by < now())
           or (h.status = 'live' and h.control_until < now()))
    for update of h skip locked
  loop
    perform public.set_browser_handoff_status(stale, 'expired', null);
    closed := closed + 1;
  end loop;
  return closed;
end;
$$;

-- The person's ----------------------------------------------------------------------------------------------------

/**
 * The person opens the hand-off asked of them: it goes live (or, joined already from a dropped network or another
 * device, stays as it is). Refused (42501) for anyone else, and (55000) once it has ended or its time ran out.
 */
create function public.join_browser_handoff(target uuid)
returns public.browser_handoffs
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.browser_handoffs;
begin
  select * into h from public.browser_handoffs x where x.id = target for update;
  if not found or h.person_id is distinct from auth.uid() or not public.is_member(h.org_id) then
    raise exception 'this hand-off is not yours' using errcode = '42501';
  end if;
  if h.status = 'waiting' and h.open_by >= now() then
    perform public.set_browser_handoff_status(h.id, 'live', null);
  elsif not (h.status = 'live' and h.control_until >= now()) then
    raise exception 'this hand-off is over' using errcode = '55000';
  end if;
  select * into h from public.browser_handoffs x where x.id = target;
  return h;
end;
$$;

/** The person ends it: «Listo» (`done`) or «No puedo» (with an optional reason of up to 200 characters). Once. */
create function public.end_browser_handoff(target uuid, done boolean, why text default null)
returns public.browser_handoffs
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.browser_handoffs;
begin
  select * into h from public.browser_handoffs x where x.id = target for update;
  if not found or h.person_id is distinct from auth.uid() or not public.is_member(h.org_id) then
    raise exception 'this hand-off is not yours' using errcode = '42501';
  end if;
  if h.status not in ('waiting', 'live') then
    raise exception 'this hand-off is over' using errcode = '55000';
  end if;
  if done is null then
    raise exception 'done or not' using errcode = '22023';
  end if;
  why := case when done then null else nullif(trim(why), '') end;
  if char_length(why) > 200 then
    raise exception 'a reason of 200 characters at most' using errcode = '22023';
  end if;
  perform public.set_browser_handoff_status(h.id, case when done then 'done' else 'cancelled' end, why);
  select * into h from public.browser_handoffs x where x.id = target;
  return h;
end;
$$;

revoke execute on function public.handoff_is_open(uuid) from public, anon, authenticated;
revoke execute on function public.in_quiet_hours(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.browser_handoff_parts(uuid) from public, anon, authenticated;
revoke execute on function public.set_browser_handoff_status(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.open_browser_handoff(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.poll_browser_handoff(uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.close_browser_handoff(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.expire_browser_handoffs() from public, anon, authenticated;
revoke execute on function public.join_browser_handoff(uuid) from public, anon;
revoke execute on function public.end_browser_handoff(uuid, boolean, text) from public, anon;
grant execute on function public.open_browser_handoff(uuid, text, text) to service_role;
grant execute on function public.poll_browser_handoff(uuid, uuid, boolean) to service_role;
grant execute on function public.close_browser_handoff(uuid, uuid) to service_role;
grant execute on function public.expire_browser_handoffs() to service_role;
grant execute on function public.join_browser_handoff(uuid) to authenticated;
grant execute on function public.end_browser_handoff(uuid, boolean, text) to authenticated;

-- The relay -------------------------------------------------------------------------------------------------------

-- The runner joins with a short-lived token the engine mints for one hand-off: role browser_relay, claim `handoff`.
-- Roles belong to the whole cluster, which a local `db reset` keeps.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'browser_relay') then
    create role browser_relay nologin noinherit;
  end if;
end;
$$;
grant browser_relay to authenticator;
grant usage on schema realtime to browser_relay;
grant select, insert on realtime.messages to browser_relay;
grant execute on function public.handoff_is_open(uuid) to browser_relay;

create policy "the person hears the hand-off asked of them while it is open"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and exists (
      select 1 from public.browser_handoffs h
      where h.id = public.handoff_topic(realtime.topic())
        and h.person_id = (select auth.uid())
        and h.status in ('waiting', 'live'))
  );

create policy "the person drives the hand-off asked of them while it is open"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and exists (
      select 1 from public.browser_handoffs h
      where h.id = public.handoff_topic(realtime.topic())
        and h.person_id = (select auth.uid())
        and h.status in ('waiting', 'live'))
  );

create policy "the runner hears the hand-off its token names while it is open"
  on realtime.messages for select to browser_relay
  using (
    realtime.messages.extension = 'broadcast'
    and public.handoff_topic(realtime.topic()) = (auth.jwt() ->> 'handoff')::uuid
    and public.handoff_is_open(public.handoff_topic(realtime.topic()))
  );

create policy "the runner streams the hand-off its token names while it is open"
  on realtime.messages for insert to browser_relay
  with check (
    realtime.messages.extension = 'broadcast'
    and public.handoff_topic(realtime.topic()) = (auth.jwt() ->> 'handoff')::uuid
    and public.handoff_is_open(public.handoff_topic(realtime.topic()))
  );
