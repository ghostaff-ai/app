-- The agents' health tools (docs/plans/ongoing/wearables.md, Readers): which
-- spaces' agents may read the kept health history, asked by the engine before
-- it offers them (apps/engine/src/healthTools.ts).
--
-- Only a personal space whose one member is the person it belongs to. The
-- engine doesn't know who will read an agent's answer: a scheduled run has
-- nobody asking, and what an agent writes in a chat or the record is read by
-- every member of the space. So a guest in someone's personal space, who never
-- reads its health (health.is_own_space), would read it through the agents;
-- with a guest in it, the space's agents read no health at all.

create function health.agents_may_read(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organizations o
    where o.id = target_org
      and o.kind = 'personal'
      and exists (select 1 from public.memberships m where m.org_id = o.id and m.user_id = o.created_by)
      and not exists (select 1 from public.memberships m where m.org_id = o.id and m.user_id <> o.created_by)
  );
$$;

revoke execute on function health.agents_may_read(uuid) from public, anon, authenticated;
grant execute on function health.agents_may_read(uuid) to service_role;
