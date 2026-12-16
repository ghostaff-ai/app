-- An organisation keeps several AI accounts and an owner says which ones the agents use
-- (docs/plans/ongoing/multiple-ai-accounts.md). The engine leaves a deactivated one out of the accounts a
-- reply or a run tries. Those connected until today stay active.

alter table public.connections add column for_agents boolean not null default true;
-- No default from here on: connections_place_last fills it in.
alter table public.connections alter column for_agents drop default;

-- A new AI account goes last, and starts active only when no other is: adding one is not using it (Álvaro,
-- 2026-12-16).
create or replace function public.connections_place_last()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'ai' and new.position = 0 then
    select coalesce(max(c.position), 0) + 1 into new.position
    from public.connections c where c.org_id = new.org_id and c.kind = 'ai';
  end if;
  if new.for_agents is null then
    new.for_agents := new.kind <> 'ai' or not exists (
      select 1 from public.connections c where c.org_id = new.org_id and c.kind = 'ai' and c.for_agents
    );
  end if;
  return new;
end;
$$;

-- An owner activates or deactivates an AI account.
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
