-- What became of each Claude subscription's week, so what expires unused can be seen and acted on
-- (docs/plans/ongoing/spare-credit-loop.md, Álvaro 2026-12-17). `connections.limits` holds only the latest reading.
--
-- - ai_limit_readings: every reading of a subscription's weekly use, kept by a trigger on connections.limits, so
--   whatever writes a reading keeps it.
-- - agent_runs.pushed_code: the run pushed a commit to a repo it writes. pushed_work also counts a file added to
--   the record, which on its own is no longer enough to go on giving an agent extra runs (runner.ts fillHeld).
-- - ai_credit_weeks, ai_credit_spend, ai_run_outcomes: what Dirección's weekly review reads (teamReview.ts).

create table public.ai_limit_readings (
  connection_id uuid not null references public.connections (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  read_at timestamptz not null,
  -- 0 to 1 of the week; the 5-hour window's, when it was said.
  week_used numeric not null,
  week_resets_at timestamptz not null,
  five_hour_used numeric,
  primary key (connection_id, read_at)
);

create index ai_limit_readings_org_recent on public.ai_limit_readings (org_id, week_resets_at desc);

alter table public.ai_limit_readings enable row level security;

create policy "members read their organisation's limit readings"
  on public.ai_limit_readings for select to authenticated
  using (public.is_member(org_id));

-- Only the trigger writes.
revoke insert, update, delete, truncate on public.ai_limit_readings from anon, authenticated;

alter table public.agent_runs add column pushed_code boolean not null default false;

create function public.keep_ai_limit_reading()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.limits -> 'seven_day' ->> 'utilization' is not null
    and new.limits -> 'seven_day' ->> 'resets_at' is not null
    and new.limits ->> 'read_at' is not null
  then
    insert into public.ai_limit_readings (connection_id, org_id, read_at, week_used, week_resets_at, five_hour_used)
    values (
      new.id,
      new.org_id,
      (new.limits ->> 'read_at')::timestamptz,
      (new.limits -> 'seven_day' ->> 'utilization')::numeric,
      (new.limits -> 'seven_day' ->> 'resets_at')::timestamptz,
      (new.limits -> 'five_hour' ->> 'utilization')::numeric
    )
    on conflict do nothing;
  end if;
  return null;
end;
$$;

revoke execute on function public.keep_ai_limit_reading() from public, anon, authenticated;

create trigger keep_ai_limit_reading
  after update of limits on public.connections
  for each row when (new.limits is distinct from old.limits)
  execute function public.keep_ai_limit_reading();

-- The last reading of each subscription's week that reset since `since` or is going. The reset time is said to the
-- second and can wobble, so a week is known by its reset's nearest hour.
create function public.ai_credit_weeks(target_org uuid, since timestamptz)
returns table (connection_id uuid, resets_at timestamptz, used numeric, read_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct on (r.connection_id, date_trunc('hour', r.week_resets_at + interval '30 minutes'))
    r.connection_id,
    date_trunc('hour', r.week_resets_at + interval '30 minutes'),
    r.week_used,
    r.read_at
  from public.ai_limit_readings r
  where r.org_id = target_org and r.week_resets_at >= since
  order by r.connection_id, date_trunc('hour', r.week_resets_at + interval '30 minutes'), r.read_at desc
$$;

-- Tokens each agent used on the organisation's Claude subscriptions since `since`, by model.
create function public.ai_credit_spend(target_org uuid, since timestamptz)
returns table (
  agent_id uuid,
  model text,
  input_tokens bigint,
  output_tokens bigint,
  cache_read_tokens bigint,
  cache_write_tokens bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select u.agent_id, u.model, sum(u.input_tokens)::bigint, sum(u.output_tokens)::bigint, sum(u.cache_read_tokens)::bigint, sum(u.cache_write_tokens)::bigint
  from public.ai_usage u
  join public.connections c on c.id = u.connection_id and c.provider = 'claude'
  where u.org_id = target_org and u.at >= since
  group by 1, 2
$$;

-- How many of each agent's runs since `since` ended, and how many left something: told people, opened a decision or
-- pushed to a repo. A failed run is told to people too, and left nothing.
create function public.ai_run_outcomes(target_org uuid, since timestamptz)
returns table (agent_id uuid, runs bigint, useful bigint, extra_runs bigint, extra_useful bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    r.agent_id,
    count(*),
    count(*) filter (where r.useful),
    count(*) filter (where r.origin = 'fill'),
    count(*) filter (where r.origin = 'fill' and r.useful)
  from (
    select a.agent_id, a.origin, a.state = 'done' and (a.noteworthy or a.decisions_opened > 0 or a.pushed_code) as useful
    from public.agent_runs a
    where a.org_id = target_org and a.started_at >= since and a.state in ('done', 'failed')
  ) r
  group by 1
$$;

-- Only the engine reads them, with the service role.
revoke execute on function public.ai_credit_weeks(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.ai_credit_spend(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.ai_run_outcomes(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_credit_weeks(uuid, timestamptz) to service_role;
grant execute on function public.ai_credit_spend(uuid, timestamptz) to service_role;
grant execute on function public.ai_run_outcomes(uuid, timestamptz) to service_role;
