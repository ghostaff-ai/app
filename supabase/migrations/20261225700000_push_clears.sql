-- A chat read on one device takes its push off the person's other phones (Álvaro, 2026-12-25,
-- docs/decisions/decision-notifications.md). Reading it queues a silent push, `clear`, that names the chat and
-- shows nothing; the app wakes and takes that chat's push away.

-- A build from before this one would show the silent push as an empty notification: a phone says it takes them.
alter table public.device_tokens add column clears boolean not null default false;

alter table public.push_outbox add column from_device text;
comment on column public.push_outbox.from_device is
  'Of a clear: the phone the chat was read on, which took its own push away and is not told.';

alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in ('reply', 'daily', 'notice', 'clear'));
alter table public.push_outbox add constraint push_outbox_clear_check
  check (kind <> 'clear' or (org_id is not null and thread_id is not null and collapse_id is not null));

create unique index push_outbox_one_clear on public.push_outbox (user_id, thread_id) where kind = 'clear' and sent_at is null;
create index push_outbox_thread on public.push_outbox (user_id, thread_id, created_at desc) where thread_id is not null;

-- Dropped, not left beside the new one: a call without the new argument would fit both.
drop function public.register_device(text, text, text, text, text);

/** As 20261126400000_notifications.sql's, with `clears`: this phone's app takes a read chat's push away when told. */
create function public.register_device(token text, platform text, apns_environment text, bundle_id text, time_zone text,
                                      clears boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if nullif(trim(register_device.token), '') is null or length(register_device.token) > 4096 then
    raise exception 'a device token is required' using errcode = '22023';
  end if;
  if register_device.platform is null or register_device.platform not in ('ios', 'android') then
    raise exception 'platform must be ios or android' using errcode = '22023';
  end if;
  if register_device.platform = 'ios' and (register_device.apns_environment is null
       or register_device.apns_environment not in ('production', 'sandbox')) then
    raise exception 'an iPhone says its APNs environment: production or sandbox' using errcode = '22023';
  end if;
  if register_device.platform = 'android' and register_device.apns_environment is not null then
    raise exception 'only an iPhone has an APNs environment' using errcode = '22023';
  end if;
  -- The token goes into APNs' URL path and FCM's JSON body: only its platform's characters. An APNs
  -- token is 64 hex digits today; up to 200 leaves room for Apple to lengthen it.
  if register_device.platform = 'ios' and register_device.token !~ '^[0-9a-fA-F]{64,200}$' then
    raise exception 'an iPhone''s device token is 64 to 200 hex digits' using errcode = '22023';
  end if;
  -- (Postgres caps a regex count at 255: the 4096 bound on an Android token is the length check above.)
  if register_device.platform = 'android' and register_device.token !~ '^[A-Za-z0-9_:-]+$' then
    raise exception 'an Android device token is letters, digits and _ : -' using errcode = '22023';
  end if;
  if nullif(trim(register_device.bundle_id), '') is null or length(register_device.bundle_id) > 255 then
    raise exception 'a bundle id is required' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = register_device.time_zone) then
    raise exception 'unknown time zone' using errcode = '22023';
  end if;

  insert into public.device_tokens (token, user_id, platform, apns_environment, bundle_id, time_zone, clears, updated_at)
  values (register_device.token, auth.uid(), register_device.platform, register_device.apns_environment,
          register_device.bundle_id, register_device.time_zone, coalesce(register_device.clears, false), clock_timestamp())
  on conflict on constraint device_tokens_pkey do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        apns_environment = excluded.apns_environment,
        bundle_id = excluded.bundle_id,
        time_zone = excluded.time_zone,
        clears = excluded.clears,
        updated_at = excluded.updated_at;

  -- Ten phones a person at most, so one account can't make every push fan out without end: the
  -- most recently registered stay, and the app registers again each time it starts.
  delete from public.device_tokens d
  where d.user_id = auth.uid()
    and d.token not in (
      select k.token from public.device_tokens k
      where k.user_id = auth.uid()
      order by k.updated_at desc, k.token
      limit 10);
end;
$$;

revoke execute on function public.register_device(text, text, text, text, text, boolean) from public, anon;
grant execute on function public.register_device(text, text, text, text, text, boolean) to authenticated;

drop function public.mark_thread_read(uuid);

/**
 * As 20261212900000_chat_list_menu.sql's: marks a thread the person may see as read up to now. When a push of it may
 * be on another phone of theirs, it also queues the `clear` that takes it away, and answers true: the app then asks the
 * engine to send it (`POST /pushes`), or the tick does. `on_device` is the reading phone's own token.
 */
create function public.mark_thread_read(target_thread uuid, on_device text default null)
returns boolean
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

  insert into public.push_outbox (user_id, org_id, kind, thread_id, title, body, data, collapse_id, from_device)
  select auth.uid(), t.org_id, 'clear', t.id, '', '', jsonb_build_object('kind', 'clear', 'thread', t.id), t.id::text, on_device
  where exists (
      select 1 from public.push_outbox o
      where o.user_id = auth.uid() and o.thread_id = t.id and o.kind = 'reply'
        -- Sent, or being sent: a chat open on the computer is read while the push is on its way.
        and (o.outcome = 'sent' or (o.outcome is null and o.claimed_at is not null))
        and o.claimed_at > now() - interval '7 days'
        and not exists (
          select 1 from public.push_outbox c
          where c.user_id = o.user_id and c.thread_id = o.thread_id and c.kind = 'clear' and c.created_at > o.claimed_at
            and c.outcome is distinct from 'stale'))
    and exists (
      select 1 from public.device_tokens d
      where d.user_id = auth.uid() and d.clears and d.token is distinct from on_device)
  on conflict do nothing;
  return found;
end;
$$;

revoke execute on function public.mark_thread_read(uuid, text) from public, anon;
grant execute on function public.mark_thread_read(uuid, text) to authenticated;

/** As 20261213950000_agent_ping_levels.sql's, and a `clear` neither passes the push it takes away nor takes a newer one. */
create or replace function public.claim_pushes(max_rows integer)
returns setof public.push_outbox
language plpgsql
security definer
set search_path = ''
as $$
begin
  if max_rows is null or max_rows < 1 then
    raise exception 'max_rows must be at least 1' using errcode = '22023';
  end if;

  update public.push_outbox o
  set outcome = 'stale', sent_at = now()
  where o.kind = 'reply' and o.sent_at is null
    and coalesce(o.send_after, o.created_at) < now() - interval '1 hour'
    and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes');

  update public.push_outbox o
  set outcome = 'read', sent_at = now()
  from public.messages m, public.thread_reads r
  where o.kind = 'reply' and o.sent_at is null
    and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes')
    and m.id = o.message_id
    and r.thread_id = o.thread_id and r.user_id = o.user_id
    and r.read_at >= coalesce(m.finished_at, m.created_at);

  -- A newer answer, not read yet, is out or goes now: it replaces the read one on the phone by itself, and taking the
  -- chat's push away would take that one.
  update public.push_outbox o
  set outcome = 'stale', sent_at = now()
  where o.kind = 'clear' and o.sent_at is null
    and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes')
    and exists (
      select 1 from public.push_outbox n
      join public.messages m on m.id = n.message_id
      left join public.thread_reads r on r.thread_id = n.thread_id and r.user_id = n.user_id
      where n.kind = 'reply' and n.user_id = o.user_id and n.thread_id = o.thread_id
        and (n.outcome is null or n.outcome = 'sent')
        and (n.send_after is null or n.send_after <= now())
        and coalesce(m.finished_at, m.created_at) > coalesce(r.read_at, '-infinity'));

  return query
  update public.push_outbox o
  set claimed_at = now()
  where o.id in (
    select x.id from public.push_outbox x
    where x.sent_at is null
      -- Not before the push it takes away: one being sent right now is waited for.
      and not (x.kind = 'clear' and exists (
        select 1 from public.push_outbox n
        where n.kind = 'reply' and n.user_id = x.user_id and n.thread_id = x.thread_id
          and n.sent_at is null and n.claimed_at >= now() - interval '2 minutes'))
      and (x.send_after is null or x.send_after <= now())
      and (x.claimed_at is null or x.claimed_at < now() - interval '2 minutes')
    order by x.created_at
    limit max_rows
    for update skip locked
  )
  returning o.*;
end;
$$;
