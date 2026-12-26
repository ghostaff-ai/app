-- Usage data (usage-data.md, agents-under-agents.md): usage_day also counts Equipo's filters, `team_filtered`, one
-- metric per filter chosen (team_filtered_mine, team_filtered_waiting…), as it counts the widgets. The app has
-- recorded them since 2026-12-18; until now they reached BigQuery only as events. The rest is as it was in
-- 20261220000000_widget_settings.sql.

create or replace function public.usage_day(target_day date)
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
      from public.messages g, bounds b where g.import_key is null and g.created_at >= b.t0 and g.created_at < b.t1 group by g.org_id, g.author_kind
    union all
    select g.org_id, 'people_writing', count(distinct g.author_user)
      from public.messages g, bounds b
      where g.author_kind = 'person' and g.import_key is null and g.created_at >= b.t0 and g.created_at < b.t1 group by g.org_id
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
    union all
    -- What waits for a person when the day ends, and how many days an answer given that day had waited (half waited
    -- no longer than this). A record's decision says the day it was opened, not the hour.
    select d.org_id, 'decisions_waiting', count(*)
      from public.decisions d, bounds b
      where d.created_on <= target_day and (d.answered_at is null or d.answered_at >= b.t1) and (d.closed_at is null or d.closed_at >= b.t1)
      group by d.org_id
    union all
    select d.org_id, 'decision_wait_days_median',
           percentile_disc(0.5) within group (order by greatest(0, (d.answered_at at time zone 'Europe/Madrid')::date - d.created_on))
      from public.decisions d, bounds b where d.answered_at >= b.t0 and d.answered_at < b.t1 group by d.org_id
    union all
    -- The widgets, by what was done (widgets_viewed_phone, widget_answered_add, widget_edited_look…), and Equipo's
    -- filters by which was chosen (team_filtered_mine, team_filtered_waiting…).
    select e.org_id, e.name || '_' || v.value, count(*)
      from public.product_events e cross join bounds b cross join lateral jsonb_each_text(e.attrs) v
      where e.name in ('widgets_viewed', 'widget_answered', 'widget_asked', 'widget_moved', 'widget_edited', 'team_filtered') and e.at >= b.t0 and e.at < b.t1
      group by e.org_id, e.name, v.value
  )
  select jsonb_build_object(
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object('org_id', c.org_id, 'org_name', o.name, 'org_kind', o.kind, 'metric', c.metric, 'value', c.value)
                       order by o.name, c.metric)
      from counts c join public.organizations o on o.id = c.org_id
      where c.value > 0 or c.metric = 'decision_wait_days_median'
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('at', e.at, 'org_id', e.org_id, 'org_name', o.name, 'actor', e.actor, 'name', e.name, 'attrs', e.attrs)
                       order by e.id)
      from public.product_events e join public.organizations o on o.id = e.org_id, bounds b
      where e.at >= b.t0 and e.at < b.t1
    ), '[]'::jsonb)
  )
$$;
