-- Usage data to BigQuery (docs/plans/ongoing/usage-data.md): each night the engine exports the
-- day that ended, in Madrid, to the dataset `usage` in the environment's own Google Cloud
-- project: that day's events (product_events) and counts per organisation from what the
-- database already holds. The first export goes back to the first organisation, so Producto
-- starts with the history. Nothing here is the app's: no app role reads it or calls it.

-- The days already in BigQuery, so a missed night is caught up and none is sent twice.
create table public.usage_exports (
  day date primary key,
  exported_at timestamptz not null default now()
);

alter table public.usage_exports enable row level security;
revoke all on public.usage_exports from anon, authenticated;

-- One Madrid day of usage: events with the organisation's name, and counts per organisation
-- (only those above zero). Counts of what people wrote, never what they wrote.
create function public.usage_day(target_day date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select (target_day::timestamp at time zone 'Europe/Madrid') as t0,
           ((target_day + 1)::timestamp at time zone 'Europe/Madrid') as t1
  ),
  counts as (
    select m.org_id, 'members' as metric, count(*) as value
      from public.memberships m, bounds b where m.created_at < b.t1 group by m.org_id
    union all
    select m.org_id, 'members_joined', count(*)
      from public.memberships m, bounds b where m.created_at >= b.t0 and m.created_at < b.t1 group by m.org_id
    union all
    select a.org_id, 'agents', count(*)
      from public.agents a, bounds b where a.created_at < b.t1 group by a.org_id
    union all
    select d.org_id, 'decisions_created', count(*)
      from public.decisions d where d.created_on = target_day group by d.org_id
    union all
    select d.org_id, 'decisions_answered', count(*)
      from public.decisions d, bounds b where d.answered_at >= b.t0 and d.answered_at < b.t1 group by d.org_id
    union all
    select d.org_id, 'people_deciding', count(distinct d.answered_by)
      from public.decisions d, bounds b where d.answered_at >= b.t0 and d.answered_at < b.t1 group by d.org_id
    union all
    select t.org_id, 'threads_created', count(*)
      from public.threads t, bounds b where t.created_at >= b.t0 and t.created_at < b.t1 group by t.org_id
    union all
    select g.org_id, 'messages_' || g.author_kind, count(*)
      from public.messages g, bounds b where g.created_at >= b.t0 and g.created_at < b.t1 group by g.org_id, g.author_kind
    union all
    select g.org_id, 'people_writing', count(distinct g.author_user)
      from public.messages g, bounds b
      where g.author_kind = 'person' and g.created_at >= b.t0 and g.created_at < b.t1 group by g.org_id
    union all
    select r.org_id, 'runs_' || r.origin, count(*)
      from public.agent_runs r, bounds b where r.started_at >= b.t0 and r.started_at < b.t1 group by r.org_id, r.origin
    union all
    select r.org_id, 'runs_' || r.state, count(*)
      from public.agent_runs r, bounds b
      where r.state <> 'running' and r.started_at >= b.t0 and r.started_at < b.t1 group by r.org_id, r.state
    union all
    select r.org_id, 'run_minutes', round(sum(extract(epoch from r.finished_at - r.started_at)) / 60)::bigint
      from public.agent_runs r, bounds b
      where r.finished_at is not null and r.started_at >= b.t0 and r.started_at < b.t1 group by r.org_id
    union all
    select e.org_id, 'people_visiting', count(distinct e.actor)
      from public.product_events e, bounds b where e.at >= b.t0 and e.at < b.t1 group by e.org_id
    union all
    select e.org_id, 'visits_' || (e.attrs ->> 'screen'), count(*)
      from public.product_events e, bounds b
      where e.name = 'screen_viewed' and e.attrs ? 'screen' and e.at >= b.t0 and e.at < b.t1
      group by e.org_id, e.attrs ->> 'screen'
  )
  select jsonb_build_object(
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object('org_id', c.org_id, 'org_name', o.name, 'org_kind', o.kind, 'metric', c.metric, 'value', c.value)
                       order by o.name, c.metric)
      from counts c join public.organizations o on o.id = c.org_id
      where c.value > 0
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('at', e.at, 'org_id', e.org_id, 'org_name', o.name, 'actor', e.actor, 'name', e.name, 'attrs', e.attrs)
                       order by e.id)
      from public.product_events e join public.organizations o on o.id = e.org_id, bounds b
      where e.at >= b.t0 and e.at < b.t1
    ), '[]'::jsonb)
  )
$$;

revoke execute on function public.usage_day(date) from public, anon, authenticated;
grant execute on function public.usage_day(date) to service_role;

-- The first Madrid day there is anything to export: the first organisation's.
create function public.usage_first_day()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select min((created_at at time zone 'Europe/Madrid')::date) from public.organizations
$$;

revoke execute on function public.usage_first_day() from public, anon, authenticated;
grant execute on function public.usage_first_day() to service_role;
