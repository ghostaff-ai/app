-- An AI account kept without the agents using it (docs/plans/ongoing/multiple-ai-accounts.md): a key for
-- trials, or one an owner wants to rest. The engine leaves it out of the accounts a reply or a run tries.

alter table public.connections add column for_agents boolean not null default true;

-- An owner says whether the agents use an AI account.
create function public.set_ai_connection_for_agents(target uuid, enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  select c.org_id into org from public.connections c where c.id = target and c.kind = 'ai';
  -- Not found reads the same as not an owner: never reveal another organisation's ids.
  if org is null or not public.is_owner(org) then
    raise exception 'only an owner says which AI accounts the agents use' using errcode = '42501';
  end if;
  if enabled is null then
    raise exception 'say whether the agents use it' using errcode = '22023';
  end if;
  update public.connections set for_agents = enabled, updated_at = now() where id = target;
end;
$$;

revoke execute on function public.set_ai_connection_for_agents(uuid, boolean) from public, anon;
grant execute on function public.set_ai_connection_for_agents(uuid, boolean) to authenticated;
