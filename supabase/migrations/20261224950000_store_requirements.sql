-- What the app stores ask before the app is public (docs/plans/ongoing/public-release.md, items 1 and 2).
--
-- - ai_consents: that a person was told which AIs their data goes to and said yes (Apple 5.1.2(i)). Only the app asks:
--   nothing in the engine reads it, so agents, routines and app versions from before go on as they were.
-- - message_reports: an agent's message somebody reported to Ghostaff (Google Play's AI-generated content policy).
--   It leaves the organisation for us, so it holds the least: that message's own words, what kinds of thing came with them, and why.
--   Nobody in the app reads it, the reporter's own organisation included; it goes after 180 days.

create table public.ai_consents (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Which words they agreed to (AI_CONSENT_VERSION in packages/shared); a later version asks again.
  version integer not null check (version between 1 and 1000),
  agreed_at timestamptz not null default now()
);

alter table public.ai_consents enable row level security;
revoke all on public.ai_consents from anon, authenticated;
grant select on public.ai_consents to authenticated;
create policy "a person reads their own consent" on public.ai_consents for select to authenticated
  using (user_id = (select auth.uid()));

/** The signed-in person agrees to `agreed_version` of the words. Again, or an older one, keeps the first date. */
create function public.agree_to_ai(agreed_version integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A tool signed in as the person doesn't speak for them here.
  if auth.uid() is null or auth.jwt() ? 'client_id' then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into public.ai_consents as c (user_id, version) values (auth.uid(), agreed_version)
  on conflict (user_id) do update set version = excluded.version, agreed_at = now()
  where c.version < excluded.version;
end;
$$;

create table public.message_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Null once the message is gone; its words stay here until the report goes.
  message_id uuid references public.messages (id) on delete set null,
  reason text not null check (reason in ('offensive', 'dangerous', 'false', 'other')),
  said text not null check (length(said) <= 4000),
  -- What it carried besides words, by the type of its parts: `document`, `decision`… Never the thing itself.
  carried text[] not null,
  created_at timestamptz not null default now(),
  -- When Ghostaff's founders were told (tell_message_reports).
  told_at timestamptz,
  unique (message_id, user_id)
);

create index message_reports_org on public.message_reports (org_id);
create index message_reports_user on public.message_reports (user_id, created_at);
create index message_reports_created on public.message_reports (created_at);
create index message_reports_untold on public.message_reports (created_at) where told_at is null;

alter table public.message_reports enable row level security;
revoke all on public.message_reports from anon, authenticated;

/**
 * Reports an agent's finished message to Ghostaff. The words are read here, never taken from the caller, without what
 * the message quotes: those are somebody else's. A message the person can't see is not found. Reporting it again
 * changes nothing. At most 20 a day each: every one reaches a founder.
 */
create function public.report_message(target_message uuid, why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  m public.messages;
begin
  if me is null or auth.jwt() ? 'client_id' then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if why is null or why not in ('offensive', 'dangerous', 'false', 'other') then
    raise exception 'not a reason to report a message' using errcode = '22023';
  end if;
  select * into m from public.messages x where x.id = target_message;
  if not found or not public.is_member(m.org_id) or public.thread_level(m.thread_id) = 'none'
    or m.author_kind <> 'agent' or m.state = 'working' or m.deleted_at is not null then
    raise exception 'message not found' using errcode = 'P0002';
  end if;

  -- One of a person's at a time, so the day's count holds.
  perform pg_advisory_xact_lock(hashtextextended('report_message:' || me::text, 0));
  if exists (select 1 from public.message_reports r where r.message_id = m.id and r.user_id = me) then
    return;
  end if;
  if (select count(*) from public.message_reports r where r.user_id = me and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'too many reports today' using errcode = '54000';
  end if;
  insert into public.message_reports (org_id, user_id, message_id, reason, said, carried)
  select m.org_id, me, m.id, why,
    left(coalesce(string_agg(p.part->>'text', E'\n\n' order by p.place) filter (where p.part->>'type' = 'text'), ''), 4000),
    coalesce(array_agg(distinct p.part->>'type') filter (where p.part->>'type' not in ('text', 'quote')), '{}')
  from jsonb_array_elements(m.parts) with ordinality p (part, place);
end;
$$;

/**
 * Tells the founders, in their own space's main agent's chat, that there are reports they haven't heard of; how many.
 * At most once in three hours, the ones since then together, so nobody floods them. Only how many and why: what was said stays in message_reports, out of a chat an AI reads and others are in.
 */
create function public.tell_message_reports(target_org uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer;
  reasons text;
begin
  if exists (select 1 from public.message_reports r where r.told_at > now() - interval '3 hours') then
    return 0;
  end if;
  with told as (
    update public.message_reports r set told_at = now() where r.told_at is null returning r.reason
  ), counted as (
    select t.reason, count(*)::integer as n from told t group by t.reason
  )
  select coalesce(sum(c.n), 0)::integer,
    string_agg(case c.reason when 'offensive' then 'es ofensivo' when 'dangerous' then 'es peligroso'
                 when 'false' then 'engaña o se inventa cosas' else 'otro motivo' end || ' (' || c.n || ')', ', ' order by c.n desc, c.reason)
    into total, reasons
  from counted c;
  if total = 0 then
    return 0;
  end if;
  -- One transaction with the message: if nobody can be told, they stay to be told.
  if public.notify_owners(target_org,
    case when total = 1 then 'Han denunciado un mensaje de un agente' else 'Han denunciado ' || total || ' mensajes de agentes' end
    || ': ' || reasons || E'.\n\nLo que decía no está en este chat. Para leerlo, pídeselo a quien lleva la base de datos de Ghostaff: está en `message_reports`.'
    || E'\n\n<nivel>te_necesita</nivel>') = 0 then
    raise exception 'this organisation has no main agent to hear of the reports' using errcode = 'P0002';
  end if;
  return total;
end;
$$;

/** Deletes the reports older than 180 days; how many. */
create function public.forget_old_message_reports()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (delete from public.message_reports r where r.created_at < now() - interval '180 days' returning 1)
  select count(*)::integer from gone;
$$;

revoke execute on function public.agree_to_ai(integer) from public, anon;
revoke execute on function public.report_message(uuid, text) from public, anon;
revoke execute on function public.tell_message_reports(uuid) from public, anon, authenticated;
revoke execute on function public.forget_old_message_reports() from public, anon, authenticated;
grant execute on function public.agree_to_ai(integer) to authenticated;
grant execute on function public.report_message(uuid, text) to authenticated;
grant execute on function public.tell_message_reports(uuid) to service_role;
grant execute on function public.forget_old_message_reports() to service_role;
