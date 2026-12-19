-- A band read over Bluetooth (docs/plans/ongoing/band-bridge.md): Jaime's Veepoo
-- band sends what it measures through his bridge app to the engine's
-- POST /health/ingest, which keeps it here like any other band's history.
--
-- records gains three kinds:
--   sample  Veepoo's «original data», one every 5 or 10 minutes (heart rate,
--           steps, calories, distance);
--   rr      one block of beat-to-beat intervals a minute;
--   device  the band's model and firmware, so health.sources stays brand-neutral.
-- A band's records arrive every minute, so its daily metrics are recomputed for
-- the days a call touched only (replace_day_metrics), never from its whole history.

alter table health.records drop constraint records_kind_check;
alter table health.records add constraint records_kind_check
  check (kind in ('cycle', 'recovery', 'sleep', 'workout', 'body', 'sample', 'rr', 'device'));

-- The engine loads one source's records of a few days (payload.date, the band's local day).
create index records_source_kind_day on health.records (source_id, kind, (payload ->> 'date'));

-- A source's daily metrics for those days only, replaced in one transaction:
-- every metric of the source on those days goes, the rows given come in, the
-- other days are untouched. Rows: [{day, metric, value, unit}], each on one of
-- the days (anything else is refused, so a caller can't reach a day it didn't
-- recompute). The source's row is locked first, so two calls for the same source
-- take turns instead of colliding on (source_id, day, metric).
create function health.replace_day_metrics(target_source uuid, days date[], rows jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  target_org uuid;
  target_provider text;
begin
  select s.org_id, s.provider into target_org, target_provider
  from health.sources s where s.id = target_source
  for update;
  if not found then
    raise exception 'no such health source' using errcode = 'P0002';
  end if;
  if days is null or cardinality(days) = 0 then
    raise exception 'days must name at least one day' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(rows) as r(day date)
    where r.day is null or not (r.day = any (days))
  ) then
    raise exception 'a metric is on a day not being replaced' using errcode = '22023';
  end if;
  delete from health.metrics where source_id = target_source and day = any (days);
  insert into health.metrics (org_id, source_id, source, day, metric, value, unit)
  select target_org, target_source, target_provider, r.day, r.metric, r.value, r.unit
  from jsonb_to_recordset(rows) as r(day date, metric text, value numeric, unit text);
end;
$$;

revoke execute on function health.replace_day_metrics(uuid, date[], jsonb) from public, anon, authenticated;
grant execute on function health.replace_day_metrics(uuid, date[], jsonb) to service_role;
