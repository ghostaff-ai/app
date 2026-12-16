-- An Android emulator for an agent's run (docs/plans/ongoing/android-emulator-for-agents.md): a temporary
-- Google Cloud machine the engine creates for one run and deletes when it ends (apps/engine/src/emulators.ts).
--
-- - agents.emulator: whether its runs may ask for one. Off for every agent until a founder turns it on.
-- - emulator_machines: each machine given, the engine's alone. It says which machines should exist, so the tick
--   deletes any other, and how long each agent has used them today.

alter table public.agents add column emulator boolean not null default false;

create table public.emulator_machines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  run_id uuid not null references public.agent_runs (id) on delete cascade,
  -- Google deletes the machine by itself this long after creating it.
  max_seconds integer not null check (max_seconds between 60 and 10800),
  created_at timestamptz not null default now(),
  -- The run says it is still there every few minutes; one that stops saying so was killed.
  renewed_at timestamptz not null default now(),
  -- When the engine saw it gone.
  ended_at timestamptz
);

create unique index emulator_machines_one_per_run on public.emulator_machines (run_id) where ended_at is null;
create index emulator_machines_agent on public.emulator_machines (agent_id, created_at desc);

alter table public.emulator_machines enable row level security;
revoke all on public.emulator_machines from anon, authenticated;

-- Notes a machine for a run before it is created, with how long it may live: at most `longest_seconds`, and no more
-- than its agent has left of `day_seconds` today (Madrid). One statement under the agent's row lock, so two runs
-- never spend the same time twice. Raises emulator_not_allowed, emulator_taken or emulator_day_spent.
create function public.take_emulator(target_run uuid, longest_seconds integer, day_seconds integer)
returns public.emulator_machines
language plpgsql
security definer
set search_path = ''
as $$
declare
  run public.agent_runs;
  allowed boolean;
  today timestamptz := date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
  used integer;
  machine public.emulator_machines;
begin
  select r.* into run from public.agent_runs r where r.id = target_run and r.state = 'running' and r.resume_at is null;
  select a.emulator into allowed from public.agents a where a.id = run.agent_id and a.org_id = run.org_id for update;
  if allowed is not true then
    raise exception 'emulator_not_allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.emulator_machines m where m.run_id = target_run and m.ended_at is null) then
    raise exception 'emulator_taken' using errcode = '23505';
  end if;
  -- One not seen gone yet counts until now, and never past the time Google gives it.
  select coalesce(sum(greatest(0, extract(epoch from
      least(coalesce(m.ended_at, now()), m.created_at + make_interval(secs => m.max_seconds)) - greatest(m.created_at, today)))), 0)::integer
    into used
    from public.emulator_machines m
    where m.agent_id = run.agent_id and coalesce(m.ended_at, now()) > today;
  -- Under ten minutes is not worth a machine.
  if day_seconds - used < 600 then
    raise exception 'emulator_day_spent' using errcode = '53400';
  end if;
  insert into public.emulator_machines (org_id, agent_id, run_id, max_seconds)
  values (run.org_id, run.agent_id, run.id, least(longest_seconds, day_seconds - used))
  returning * into machine;
  return machine;
end;
$$;

revoke execute on function public.take_emulator(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.take_emulator(uuid, integer, integer) to service_role;
