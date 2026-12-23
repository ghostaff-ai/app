-- Someone who deletes their account while a space of theirs is closing leaves it as they would an open one
-- (end_membership, 20261223600000_member_leaves.sql): what they had there passes to an owner who may bring it back,
-- their access goes, and an invitation gives what it says. And of two owners who go at once, the second stays among
-- those who may bring it back, so a space never closes with nobody left to.

/** Takes a person out of a closing space, handing over to its oldest owner who isn't deleting their account. */
create function public.leave_closing(target_org uuid, person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  heir uuid;
begin
  select c.user_id into heir from public.closing_members c
  where c.org_id = target_org and c.role = 'owner' and c.user_id <> person
    and not exists (select 1 from public.account_closings a where a.user_id = c.user_id)
  order by c.created_at, c.user_id limit 1;
  -- The agents that answered to them wait in their row (start_closing): in the heir's, they answer to the heir.
  update public.closing_members h set agents = h.agents || c.agents
  from public.closing_members c
  where h.org_id = target_org and h.user_id = heir and c.org_id = target_org and c.user_id = person;
  perform public.end_membership(target_org, person, heir);
  delete from public.closing_members c where c.org_id = target_org and c.user_id = person;
end;
$$;
revoke execute on function public.leave_closing(uuid, uuid) from public, anon, authenticated;

/** As it was (20261223672000_delete_account.sql), with leave_closing for whoever is deleting their account. */
create or replace function public.put_back(target_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  gone uuid;
begin
  if exists (select 1 from public.account_closings a where a.user_id = auth.uid()) then
    raise exception 'this account is being deleted' using errcode = '55000';
  end if;
  -- Whoever is deleting their account stays out, and what was theirs passes to an owner who comes back.
  for gone in select c.user_id from public.closing_members c join public.account_closings a on a.user_id = c.user_id
              where c.org_id = target_org order by c.user_id loop
    perform public.leave_closing(target_org, gone);
  end loop;

  update public.organizations x set closes_on = null, closed_by = null where x.id = target_org;
  insert into public.memberships (org_id, user_id, role, display_name, created_at)
  select c.org_id, c.user_id, c.role, c.display_name, c.created_at from public.closing_members c where c.org_id = target_org;
  update public.agents a set reports_to = c.user_id
  from public.closing_members c
  where c.org_id = target_org and a.id = any (c.agents) and a.org_id = target_org and a.reports_to is null and a.reports_to_agent is null;
  update public.plan_tasks t set person_id = c.user_id
  from public.closing_members c
  where c.org_id = target_org and t.id = any (c.tasks) and t.org_id = target_org and t.person_id is null and t.owner_kind = 'person';
  delete from public.closing_members c where c.org_id = target_org;
end;
$$;

/** As it was (20261223672000_delete_account.sql), with leave_closing for what is already closing, one person at a time. */
create or replace function public.start_account_closing(person uuid, closed timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  heir uuid;
  held text[] := '{}';
  alone uuid[] := '{}';
  own_space uuid;
begin
  -- Holds back whoever would add them somewhere (refuse_account_closing), not a row that only points at them.
  perform 1 from auth.users u where u.id = person for no key update;
  if not found or exists (select 1 from public.account_closings c where c.user_id = person) then
    raise exception 'no account to close' using errcode = '55000';
  end if;

  -- Each held as leave_organization and the rest hold it, so its owners don't change underneath.
  for m in select o.id, o.name, o.kind, o.created_by from public.organizations o
           where exists (select 1 from public.memberships x where x.org_id = o.id and x.user_id = person)
           order by o.id for no key update of o loop
    -- Asked again now that it is held: an owner may have closed it, or taken them out, while this waited for it.
    continue when not exists (select 1 from public.memberships x where x.org_id = m.id and x.user_id = person);
    if not exists (select 1 from public.memberships x where x.org_id = m.id and x.user_id <> person) then
      alone := alone || m.id;
    elsif public.next_owner(m.id, person) is null then
      held := held || m.name;
    end if;
  end loop;
  if cardinality(held) > 0 then
    raise exception 'the only owner of a space with others in it' using errcode = '55000', detail = to_json(held)::text;
  end if;

  for m in select o.id, o.kind, o.created_by from public.organizations o
           join public.memberships x on x.org_id = o.id and x.user_id = person order by o.id loop
    if m.id = any (alone) then
      -- As close_organization holds it; and again whether they are alone, as someone may have joined since the look.
      perform 1 from public.organizations o where o.id = m.id for update;
      if exists (select 1 from public.memberships x where x.org_id = m.id and x.user_id <> person) then
        raise exception 'someone has just joined one of their spaces' using errcode = '55000', detail = '[]';
      end if;
      perform public.start_closing(m.id, person, closed);
    else
      heir := public.next_owner(m.id, person);
      perform public.end_membership(m.id, person, heir);
      if m.kind = 'personal' and m.created_by = person then
        own_space := m.id;
      end if;
    end if;
  end loop;

  -- One already closing that another owner may bring back comes back without them.
  for m in select c.org_id, o.kind, o.created_by from public.closing_members c join public.organizations o on o.id = c.org_id
           where c.user_id = person and not (c.org_id = any (alone)) order by c.org_id loop
    -- Two of its owners at once would each count on the other: the second looks once the first is out. Not the
    -- organisation's row: reopen_organization holds it while it waits for this person's.
    perform pg_advisory_xact_lock(hashtextextended('leave_closing:' || m.org_id, 0));
    if exists (select 1 from public.closing_members x where x.org_id = m.org_id and x.user_id <> person and x.role = 'owner') then
      perform public.leave_closing(m.org_id, person);
      if m.kind = 'personal' and m.created_by = person then
        own_space := m.org_id;
      end if;
    end if;
  end loop;

  insert into public.account_closings (user_id, closed_at, closes_on, closed_orgs, left_space)
  values (person, closed, closed + interval '30 days', alone, own_space);
  return closed + interval '30 days';
end;
$$;
