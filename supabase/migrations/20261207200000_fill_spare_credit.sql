-- Extra runs from a subscription's spare weekly use (docs/plans/ongoing/ordago-agents-in-ghostaff.md,
-- «Spare credit», Álvaro 2026-12-07): an agent on our runner that an owner opts in gets runs beyond its
-- timetable while the organisation's Claude subscription is behind its week's pace (apps/engine/src/spareCredit.ts).
--
-- - agents.fills_spare: the opt-in, off for every agent until an owner turns it on, from the agent's
--   settings or by approving its main agent's proposal (settings.ts, rule 6), through set_agent_fills_spare.
-- - agent_runs.origin `fill`: those runs, so they never count against the timetable's daily cap (`ritmo`)
--   and their own day's cap counts only them.

alter table public.agents add column fills_spare boolean not null default false;

alter table public.agent_runs drop constraint agent_runs_origin_check;
alter table public.agent_runs
  add constraint agent_runs_origin_check check (origin in ('person', 'schedule', 'routine', 'fill'));

create function public.set_agent_fills_spare(target_agent uuid, fills boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
begin
  select a.org_id into target_org from public.agents a where a.id = target_agent;
  if not found or not public.is_owner(target_org) then
    raise exception 'only an owner chooses whether an agent uses spare credit' using errcode = '42501';
  end if;
  if fills is null then
    raise exception 'fills is true or false' using errcode = '22023';
  end if;
  update public.agents set fills_spare = fills where id = target_agent;
end;
$$;
revoke execute on function public.set_agent_fills_spare(uuid, boolean) from public, anon;
grant execute on function public.set_agent_fills_spare(uuid, boolean) to authenticated;
