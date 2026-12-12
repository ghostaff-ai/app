-- A settings change the main agent proposes on its own (docs/plans/ongoing/agent-settings.md, decision 8).
-- A routine's turn has nobody to read the settings as, so the engine reads them with its own client and
-- shows only what every member of the organisation may see: what the agent says in its chat reaches all
-- of them, and its cards go to the owners. Owners and invitations are already visible to every member
-- or left out; this says which agents are: those no member who is not an owner is kept from
-- (agent_level_for: their own level, else the agent's member_default).

create function public.agents_every_member_sees(target_org uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from public.agents a
  where a.org_id = target_org
    and not exists (
      select 1
      from public.memberships m
      left join public.agent_access x on x.agent_id = a.id and x.user_id = m.user_id
      where m.org_id = a.org_id
        and m.role <> 'owner'
        and coalesce(x.level, a.member_default) = 'none'
    );
$$;

-- The engine's alone: a person reads the agents they may see through row-level security.
revoke execute on function public.agents_every_member_sees(uuid) from public, anon, authenticated;
grant execute on function public.agents_every_member_sees(uuid) to service_role;
