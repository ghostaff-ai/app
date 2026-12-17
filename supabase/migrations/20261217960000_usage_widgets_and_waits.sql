-- Usage data for Ghostaff's Producto (docs/plans/ongoing/usage-data.md): usage_day also counts what people do with
-- the agents' widgets, the decisions waiting when the day ends and how long the answered ones had waited. A median
-- of zero days is news (answered the same day), so it is the one metric sent at zero. The rest is as it was in
-- 20261213400000_chat_import.sql.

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
    -- The widgets, by what was done: widgets_viewed_phone, widget_answered_add…
    select e.org_id, e.name || '_' || v.value, count(*)
      from public.product_events e cross join bounds b cross join lateral jsonb_each_text(e.attrs) v
      where e.name in ('widgets_viewed', 'widget_answered', 'widget_asked', 'widget_moved') and e.at >= b.t0 and e.at < b.t1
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

-- A screen drawn twice within a minute is one visit, as in 20261210100000_product_events.sql; but three widgets put
-- away in a row are three, so only what is seen (`*_viewed`) is recorded once a minute.
create or replace function public.track_event(target_org uuid, event_name text, event_attrs jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  who text;
  k text;
  v jsonb;
begin
  if me is null or not public.is_member(target_org) then
    raise exception 'not a member of this organisation' using errcode = '42501';
  end if;
  if event_name is null or event_name !~ '^[a-z][a-z0-9_]{0,39}$' then
    raise exception 'an event name is a short lowercase identifier' using errcode = '22023';
  end if;
  if event_attrs is null or jsonb_typeof(event_attrs) <> 'object' then
    raise exception 'attributes are an object' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(event_attrs)) > 4 then
    raise exception 'at most four attributes' using errcode = '22023';
  end if;
  for k, v in select key, value from jsonb_each(event_attrs) loop
    if k !~ '^[a-z][a-z0-9_]{0,39}$' or jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[a-z][a-z0-9_]{0,39}$' then
      raise exception 'attributes are short lowercase identifiers, never free text' using errcode = '22023';
    end if;
  end loop;

  who := public.usage_actor(me);
  insert into public.product_events (org_id, actor, name, attrs)
  select target_org, who, event_name, event_attrs
  where event_name !~ '_viewed$' or not exists (
    select 1 from public.product_events e
    where e.org_id = target_org and e.actor = who and e.name = event_name and e.attrs = event_attrs
      and e.at > now() - interval '1 minute'
  );
end;
$$;
