-- Something that happened in a system of the company's own puts one of its agents to work on it (agent-wake-ups.md,
-- «An outside event», Álvaro 2026-12-15): a player reports a post in Órdago's app, and its agent Comunidad looks at it
-- before anyone is told. An aviso (20261214400000_outside_avisos.sql) only says something; this starts a run.
--
-- - answer_keys take one more scope, `wake:<agent id>`, for an agent on our runner. The same owner's keys.
-- - outside_events: what was sent, once per the sender's own id. Only the engine reads it. Its words may hold a
--   customer's personal data, so a row goes after 30 days.
-- - queue_outside_event: the engine's, for POST /events. The tick starts the run (runner.ts startOnEvents).
-- - hand_over_outside_events: an event nobody could look at reaches people as it came, so none is lost in silence.
-- - agent_runs.origin `event`: those runs.

alter table public.agent_runs drop constraint agent_runs_origin_check;
alter table public.agent_runs
  add constraint agent_runs_origin_check check (origin in ('person', 'schedule', 'routine', 'fill', 'answer', 'wake', 'event'));

create or replace function public.create_answer_key(target_org uuid, key_name text, key_scope text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry text;
  plain text;
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner makes a read key' using errcode = '42501';
  end if;
  if key_name is null or length(trim(key_name)) not between 1 and 80 then
    raise exception 'a key has a name of up to 80 characters' using errcode = '22023';
  end if;
  if key_scope is null or cardinality(key_scope) not between 1 and 20 then
    raise exception 'a key reads 1 to 20 things' using errcode = '22023';
  end if;
  foreach entry in array key_scope loop
    if entry is null or not (
      entry = 'decisions'
      or (entry ~ '^tray:[0-9a-f-]{36}/[a-z0-9][a-z0-9-]{0,59}$'
          and exists (select 1 from public.agents a where a.org_id = target_org and a.id::text = substring(entry from 6 for 36)))
      or exists (select 1 from public.agent_avisos v where v.org_id = target_org and entry = 'aviso:' || v.agent_id || '/' || v.key)
      or exists (select 1 from public.agents a where a.org_id = target_org and a.runner = 'ghostaff' and entry = 'wake:' || a.id)
    ) then
      raise exception 'a key reads decisions or a tray of this organisation''s agents, fires one of their avisos or wakes one' using errcode = '22023';
    end if;
  end loop;
  if (select count(*) from public.answer_keys k where k.org_id = target_org and k.revoked_at is null) >= 20 then
    raise exception 'at most 20 live keys' using errcode = '22023';
  end if;

  plain := 'gak_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.answer_keys (org_id, name, key_hash, scope, created_by)
  values (target_org, trim(key_name), encode(sha256(convert_to(plain, 'UTF8')), 'hex'),
          (select array_agg(distinct e order by e) from unnest(key_scope) e), auth.uid());
  return plain;
end;
$$;

create table public.outside_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  -- The sender's own name for what happened: the same one twice is the same event, sent again.
  event text not null check (length(event) between 1 and 200),
  words text not null check (length(words) between 1 and 4000),
  -- The system that sent it, as its key was named then.
  sender text not null,
  key_id uuid references public.answer_keys (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Taken by a tick that is starting a run with it.
  claimed_at timestamptz,
  run_id uuid references public.agent_runs (id) on delete set null,
  -- Told to people as it came, since no run looked at it.
  handed_at timestamptz,
  constraint outside_events_once unique (org_id, agent_id, event)
);

create index outside_events_agent on public.outside_events (agent_id);
create index outside_events_key on public.outside_events (key_id);
create index outside_events_run on public.outside_events (run_id);
create index outside_events_waiting on public.outside_events (created_at) where claimed_at is null and handed_at is null;

alter table public.outside_events enable row level security;
revoke all on public.outside_events from anon, authenticated;

/**
 * Keeps an event of an outside system for the agent's next run. Its id; null when it was already in. Refused (42501)
 * when the key is revoked, its scope doesn't name the agent, or the agent is not on our runner any more.
 */
create function public.queue_outside_event(with_key uuid, target_agent uuid, event_id text, words text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  k public.answer_keys;
  kept uuid;
begin
  select * into k from public.answer_keys x where x.id = with_key and x.revoked_at is null;
  if not found
     or not ('wake:' || target_agent = any (k.scope))
     or not exists (select 1 from public.agents a where a.id = target_agent and a.org_id = k.org_id and a.runner = 'ghostaff') then
    raise exception 'this key does not wake that agent' using errcode = '42501';
  end if;
  if words is null or length(trim(words)) not between 1 and 4000 then
    raise exception 'an event says 1 to 4000 characters' using errcode = '22023';
  end if;
  insert into public.outside_events (org_id, agent_id, event, words, sender, key_id)
  values (k.org_id, target_agent, event_id, trim(words), k.name, k.id)
  on conflict on constraint outside_events_once do nothing
  returning id into kept;
  update public.answer_keys x set last_used_at = now() where x.id = k.id;
  return kept;
end;
$$;

/**
 * On the tick: the events no run looked at (none could start within half an hour, or the run that had them failed) go to
 * the agent's chat as they came, one message for each agent, and push as `te_necesita`. How many events it told.
 */
create function public.hand_over_outside_events()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  taken record;
  told integer := 0;
begin
  for taken in
    with lost as (
      update public.outside_events e set handed_at = now()
      where e.handed_at is null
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
        || left(regexp_replace(taken.body, '</?(nivel|aviso)>', '', 'gi'), 6000)
        || case when length(taken.body) > 6000 then E'\n\n[…]' else '' end || E'\n\n<nivel>te_necesita</nivel>'
    );
    told := told + taken.n;
  end loop;
  delete from public.outside_events e where e.created_at < now() - interval '30 days';
  return told;
end;
$$;

revoke execute on function public.queue_outside_event(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.hand_over_outside_events() from public, anon, authenticated;
grant execute on function public.queue_outside_event(uuid, uuid, text, text) to service_role;
grant execute on function public.hand_over_outside_events() to service_role;
