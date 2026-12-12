-- An agent's own timetable, which a person and Dirección change (docs/plans/ongoing/agent-sheet.md,
-- slice 2). agents.schedule stays what the engine's tick reads (a cron line, Madrid time:
-- apps/engine/src/runner.ts, startScheduled); its definition gives the first one (apps/sync), and from
-- then on an owner changes it on the agent's screen, or approves Dirección's proposal
-- (settings_agent_schedule, rule 6).
--
-- The line is always built here from fields, never typed: the same shapes as routines (some weekdays,
-- or one day of the month, at an hour) plus several times a day (every N hours between two hours, on
-- some weekdays), which Órdago's Desarrollo and Releaser need. packages/shared/src/schedule.ts builds
-- the same line (scheduleCron) and reads it back for the editor (scheduleWhen).
--
-- Not a routine: a routine is a person's message to an agent at an hour, answered in their name and
-- paused when they leave; this is the agent's own work, with no person behind it, held back by its
-- `ritmo` and its CI and kept clear of by its extra runs (agent-sheet.md, «Decided while building»).

/** The cron line of a timetable's fields; raises 22023 on fields it does not take. */
create function public.schedule_cron(
  kind text,
  weekdays smallint[],
  month_day smallint,
  hour smallint,
  minute smallint,
  every_hours smallint,
  until_hour smallint
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  dow text;
  last_hour integer;
begin
  if kind is null or kind not in ('days', 'monthly', 'hours') then
    raise exception 'a timetable is days, monthly or hours' using errcode = '22023';
  end if;
  if hour is null or hour not between 0 and 23 then
    raise exception 'the hour is 0 to 23' using errcode = '22023';
  end if;
  if minute is null or minute not between 0 and 59 then
    raise exception 'the minute is 0 to 59' using errcode = '22023';
  end if;
  if kind = 'monthly' then
    if month_day is null or month_day not between 1 and 28 then
      raise exception 'the day of the month is 1 to 28' using errcode = '22023';
    end if;
    return format('%s %s %s * *', minute, hour, month_day);
  end if;

  if weekdays is null or cardinality(weekdays) = 0 or not (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]) then
    raise exception 'weekdays are 1 (Monday) to 7 (Sunday), at least one' using errcode = '22023';
  end if;
  -- Cron's Sunday is 0; all seven is `*`.
  select case when count(*) = 7 then '*' else string_agg(d::text, ',' order by d) end
  into dow
  from (select distinct (x % 7) as d from unnest(weekdays) x) days;
  if kind = 'days' then
    return format('%s %s * * %s', minute, hour, dow);
  end if;

  if every_hours is null or every_hours not between 1 and 12 then
    raise exception 'every 1 to 12 hours' using errcode = '22023';
  end if;
  if until_hour is null or until_hour not between 0 and 23 or until_hour <= hour then
    raise exception 'the last hour is after the first' using errcode = '22023';
  end if;
  if until_hour - hour < every_hours then
    raise exception 'it starts at least twice between the two hours' using errcode = '22023';
  end if;
  -- The last hour it really starts: from 8 every 2 hours up to 21 is 20.
  last_hour := hour + ((until_hour - hour) / every_hours) * every_hours;
  return format('%s %s-%s%s * * %s', minute, hour, last_hour, case when every_hours = 1 then '' else '/' || every_hours end, dow);
end;
$$;

revoke execute on function public.schedule_cron(text, smallint[], smallint, smallint, smallint, smallint, smallint) from public, anon, authenticated;

/**
 * An agent's own timetable from fields; a null kind leaves it working only when asked. Owners only, and
 * only for an agent the tick starts on its own (on our runner, or the main agent): a chat agent works on
 * its own through routines, and one still on Órdago's old system keeps that system's timetable. It counts
 * from now: a change never starts a run for an hour already gone. Returns the line it stored.
 */
create function public.set_agent_schedule(
  target_agent uuid,
  kind text,
  weekdays smallint[],
  month_day smallint,
  hour smallint,
  minute smallint,
  every_hours smallint,
  until_hour smallint
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  line text;
begin
  select * into a from public.agents x where x.id = target_agent for update;
  if not found or not public.is_owner(a.org_id) then
    raise exception 'only an owner changes when an agent works' using errcode = '42501';
  end if;
  if a.runner <> 'ghostaff' and not a.is_main then
    raise exception 'only an agent on our runner works on its own timetable; a chat agent''s are its routines' using errcode = '22023';
  end if;
  line := case when kind is null then null
    else public.schedule_cron(kind, weekdays, month_day, hour, minute, every_hours, until_hour) end;
  update public.agents x set schedule = line, last_scheduled_at = now() where x.id = target_agent;
  return line;
end;
$$;

revoke execute on function public.set_agent_schedule(uuid, text, smallint[], smallint, smallint, smallint, smallint, smallint) from public, anon;
grant execute on function public.set_agent_schedule(uuid, text, smallint[], smallint, smallint, smallint, smallint, smallint) to authenticated;
