-- A new agent's instructions reach the record even when the engine's first write fails
-- (docs/plans/ongoing/agent-start-record-retry.md).
--
-- «Que empiece» (start_agent_draft) makes the agent with its instructions in `agents.task`, and the
-- engine then commits them to the record as agentes/<slug>/AGENTS.md. When that commit failed,
-- nothing wrote them again. `task_unwritten` says the row's `task` is owed to the record: the
-- engine's sync writes the file from the row until the record holds that text (over the file of a
-- deleted agent of the same slug), and reading it back into `task` (task_in_record) clears it,
-- normally on the first tick after the start. Only a start sets it: a file a person removes after
-- that tick is never put back.

alter table public.agents
  add column task_unwritten boolean not null default false;

/** As 20261209100000_agent_drafts.sql's, marking the instructions as owed to the record. */
create or replace function public.start_agent_draft(target_draft uuid)
returns public.agents
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.agent_drafts;
  a public.agents;
  r jsonb;
begin
  d := public.open_draft_for_owner(target_draft);
  if d.name is null or d.task is null then
    raise exception 'a draft needs a name and instructions to start' using errcode = '22023';
  end if;

  a := public.create_agent(d.org_id, d.name, d.ghost, coalesce(d.department, 'direccion'), d.description);
  update public.agents set task = d.task, task_unwritten = true, accounts = d.accounts where id = a.id returning * into a;
  for r in select * from jsonb_array_elements(d.routines) loop
    perform public.create_routine(
      a.id, r->>'title', r->>'instruction', r->>'kind',
      case when r->>'kind' = 'days' then array(select (w #>> '{}')::smallint from jsonb_array_elements(r->'weekdays') w) end,
      (r->>'month_day')::smallint, (r->>'hour')::smallint, (r->>'minute')::smallint);
  end loop;

  update public.agent_drafts set status = 'started', agent_id = a.id, updated_at = now() where id = d.id;
  return a;
end;
$$;

revoke execute on function public.start_agent_draft(uuid) from public, anon;
grant execute on function public.start_agent_draft(uuid) to authenticated;
