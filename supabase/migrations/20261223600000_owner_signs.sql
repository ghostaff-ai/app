-- The app knows which decisions only an owner answers, those that carry an agent's rule (20261223200000_agent_mandates.sql),
-- so a member sees no buttons that would only be refused. A computed column: `select=owner_signs` on decisions. The
-- trigger that refuses anyone else asks the same function.

create function public.owner_signs(d public.decisions)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.agent_mandates m where m.decision_id = d.id and m.rule is not null);
$$;

revoke execute on function public.owner_signs(public.decisions) from public, anon;
grant execute on function public.owner_signs(public.decisions) to authenticated, service_role;

create or replace function public.only_owner_signs_agent_rule()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and public.owner_signs(new) and not public.is_owner(new.org_id) then
    raise exception 'only an owner signs an agent''s rule' using errcode = '42501';
  end if;
  return new;
end;
$$;
