-- Dirección's questions (docs/plans/ongoing/direccion-goes-after-you.md, «Check-ins»): what a
-- person picks to be asked, and when («¿Qué has hecho hoy?», de lunes a viernes a las 21:00). Each
-- one is a routine of Dirección's with `check_in` set to a key of the catalogue in
-- packages/shared/src/checkIns.ts; the tick fires it like any routine. Only in a personal space
-- (decision 2: in a company Dirección's chat and its pushes are the whole team's), only with the
-- space's main agent, once per key and person. They don't count towards the ten routines a person
-- may have: the catalogue already bounds them.

alter table public.agent_routines
  add column check_in text check (check_in in ('dia', 'semana', 'preocupa', 'gastos', 'sueno', 'entreno'));

create unique index agent_routines_one_check_in on public.agent_routines (org_id, created_by, check_in) where check_in is not null;

drop function public.create_routine(uuid, text, text, text, smallint[], smallint, smallint, smallint);

/**
 * A new routine with an agent the caller may talk to. Ten per person and organisation at most,
 * besides Dirección's questions (`check_in`), which are the main agent's in a personal space, one
 * per key.
 */
create function public.create_routine(
  target_agent uuid,
  title text,
  instruction text,
  kind text,
  weekdays smallint[],
  month_day smallint,
  hour smallint,
  minute smallint,
  check_in text default null
)
returns public.agent_routines
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  r public.agent_routines;
begin
  select * into a from public.agents x where x.id = target_agent;
  if not found or public.agent_level(target_agent) <> 'talk' then
    raise exception 'you may not talk to this agent' using errcode = '42501';
  end if;
  if a.runner = 'ordago_job' then
    raise exception 'this agent takes no routines until it moves to our runner' using errcode = '22023';
  end if;
  if check_in is not null then
    if not a.is_main or (select o.kind from public.organizations o where o.id = a.org_id) <> 'personal' then
      raise exception 'questions are the main agent''s, in a personal space' using errcode = '22023';
    end if;
    if exists (select 1 from public.agent_routines x where x.org_id = a.org_id and x.created_by = auth.uid() and x.check_in = create_routine.check_in) then
      raise exception 'this question is already on' using errcode = '23505';
    end if;
  elsif (select count(*) from public.agent_routines x where x.org_id = a.org_id and x.created_by = auth.uid() and x.check_in is null) >= 10 then
    raise exception 'ten routines per person at most' using errcode = '54000';
  end if;

  insert into public.agent_routines (org_id, agent_id, created_by, title, instruction, kind, weekdays, month_day, hour, minute, check_in)
  values (a.org_id, a.id, auth.uid(), trim(title), trim(instruction), kind,
          coalesce(weekdays, '{1,2,3,4,5,6,7}'), month_day, hour, coalesce(minute, 0), create_routine.check_in)
  returning * into r;
  return r;
end;
$$;

revoke execute on function public.create_routine(uuid, text, text, text, smallint[], smallint, smallint, smallint, text) from public, anon;
grant execute on function public.create_routine(uuid, text, text, text, smallint[], smallint, smallint, smallint, text) to authenticated;
