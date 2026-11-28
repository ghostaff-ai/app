-- An agent's own job, said when it is created (docs/plans/ongoing/agent-builder.md): the main agent's
-- settings_create_agent and the custom-agent screen pass what the agent does for this organisation,
-- and the app and the engine show and tell it that instead of its ghost's line. Before this, a
-- «Pedidos» drawn as the secretaria ghost answered that its job was reading the mail.
--
-- The body is 20261126300000_main_agent.sql's, unchanged, plus `description`: trimmed, null when
-- blank, at most 300 characters (the column allows 1000 for Órdago's agents; one card line is less).
-- The old four-argument signature goes, so PostgREST sees one create_agent.

drop function public.create_agent(uuid, text, text, text);

create function public.create_agent(target_org uuid, name text, ghost text, department text, description text default null)
returns public.agents
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agents;
  job text := nullif(trim(description), '');
begin
  if not public.is_owner(target_org) then
    raise exception 'only an owner adds agents' using errcode = '42501';
  end if;
  if nullif(trim(name), '') is null or length(trim(name)) > 60 then
    raise exception 'a name of up to 60 characters is required' using errcode = '22023';
  end if;
  if length(job) > 300 then
    raise exception 'a description of up to 300 characters' using errcode = '22023';
  end if;
  -- A ceiling so one organisation cannot fill the table.
  if (select count(*) from public.agents x where x.org_id = target_org) >= 50 then
    raise exception 'too many agents' using errcode = '54000';
  end if;

  insert into public.agents (org_id, name, ghost, department, description, created_by, member_default)
  values (target_org, trim(name), ghost, department, job, auth.uid(), 'read')
  returning * into a;
  return a;
end;
$$;

revoke execute on function public.create_agent(uuid, text, text, text, text) from public, anon;
grant execute on function public.create_agent(uuid, text, text, text, text) to authenticated;
