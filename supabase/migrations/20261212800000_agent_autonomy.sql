-- How much an agent decides alone (approvals-and-autonomy.md PR 2, Álvaro 2026-12-12), per agent and per
-- kind of thing it leaves to a person: 'asks' (nothing happens without a person's OK), 'veto' (it does it
-- unless a person says no) or 'alone'. No row: nobody chose, and the agent goes on as its instructions say.
-- A level is what the agent is told, never what enforces an OK: for that, the system that acts asks
-- GET /answers (20261212700000_answers_record.sql).
--
-- - agent_kinds: the kinds an agent has: 'tray:<tray>' for each of its trays and 'decision:<tipo>' for each
--   class of decision it has opened. Never 'decision:regla': a rule is always a person's to sign.
-- - list_agent_autonomy: each visible agent's kinds and their levels.
-- - set_agent_autonomy: an owner chooses one, or takes the choice back (null).
-- - forget_tray_autonomy: a tray that goes takes its 'veto' or 'alone' with it, so one that comes back by that
--   name starts with nobody's choice. An 'asks' stays: caution outlives the tray.

create table public.agent_autonomy (
  org_id uuid not null,
  agent_id uuid not null,
  kind text not null check (kind ~ '^(tray|decision):.' and length(kind) <= 200),
  level text not null check (level in ('asks', 'veto', 'alone')),
  set_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (agent_id, kind),
  -- Always in its agent's organisation.
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade
);

create index agent_autonomy_org on public.agent_autonomy (org_id);

alter table public.agent_autonomy enable row level security;

create policy "who may see an agent reads how much it decides alone"
  on public.agent_autonomy for select to authenticated
  using (public.agent_level(agent_id) <> 'none');

revoke insert, update, delete, truncate on public.agent_autonomy from anon, authenticated;
grant select on public.agent_autonomy to authenticated;

/** The kinds of thing an agent leaves to a person, each with the words it is shown by. */
create function public.agent_kinds(target_agent uuid)
returns table (kind text, title text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'tray:' || t.name, t.title from public.trays t where t.agent_id = target_agent
  union all
  select distinct 'decision:' || d.kind, d.kind from public.decisions d
  where d.agent_id = target_agent and d.kind <> 'regla' and length(d.kind) between 1 and 180;
$$;

revoke execute on function public.agent_kinds(uuid) from public, anon, authenticated;

/**
 * The kinds of every agent of the organisation the caller may see, and the level of each: null when nobody
 * chose one. An 'asks' whose tray is gone still shows, `current` false, so an owner can take it back.
 */
create function public.list_agent_autonomy(target_org uuid)
returns table (agent_id uuid, kind text, title text, level text, current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, x.kind, x.title, x.level, x.current
  from public.agents a
  cross join lateral (
    select coalesce(k.kind, s.kind) as kind, coalesce(k.title, substr(s.kind, strpos(s.kind, ':') + 1)) as title, s.level,
      k.kind is not null as current
    from public.agent_kinds(a.id) k
    full join (select y.kind, y.level from public.agent_autonomy y where y.agent_id = a.id) s on s.kind = k.kind
  ) x
  where a.org_id = target_org and public.is_member(target_org) and public.agent_level(a.id) <> 'none'
  order by a.id, 2;
$$;

revoke execute on function public.list_agent_autonomy(uuid) from public, anon;
grant execute on function public.list_agent_autonomy(uuid) to authenticated;

/** How much an agent decides alone in one kind of thing. Owners only; null takes the choice back. */
create function public.set_agent_autonomy(target_agent uuid, target_kind text, new_level text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
begin
  select a.org_id into target_org from public.agents a where a.id = target_agent for update;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner chooses how much an agent decides alone' using errcode = '42501';
  end if;
  if new_level is null then
    delete from public.agent_autonomy s where s.agent_id = target_agent and s.kind = target_kind;
    return;
  end if;
  if new_level not in ('asks', 'veto', 'alone') then
    raise exception 'level must be asks, veto or alone' using errcode = '22023';
  end if;
  -- Held until this commits, so a tray going away meanwhile finds the level to forget.
  perform 1 from public.trays t where t.agent_id = target_agent and 'tray:' || t.name = target_kind for share;
  if not exists (select 1 from public.agent_kinds(target_agent) k where k.kind = target_kind) then
    raise exception 'this agent has nothing of that kind' using errcode = '22023';
  end if;
  insert into public.agent_autonomy (org_id, agent_id, kind, level, set_by)
  values (target_org, target_agent, target_kind, new_level, auth.uid())
  on conflict (agent_id, kind) do update set level = excluded.level, set_by = excluded.set_by, updated_at = now();
end;
$$;

revoke execute on function public.set_agent_autonomy(uuid, text, text) from public, anon;
grant execute on function public.set_agent_autonomy(uuid, text, text) to authenticated;

create function public.forget_tray_autonomy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.agent_autonomy s
  where s.agent_id = old.agent_id and s.kind = 'tray:' || old.name and s.level <> 'asks';
  return null;
end;
$$;

revoke execute on function public.forget_tray_autonomy() from public, anon, authenticated;

create trigger forget_tray_autonomy
  after delete on public.trays
  for each row execute function public.forget_tray_autonomy();
