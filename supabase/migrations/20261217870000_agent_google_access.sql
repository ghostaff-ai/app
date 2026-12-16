-- Which Google Cloud account an agent's runs get (docs/architecture.md, «A customer's Google Cloud»):
-- - `off`: none. What a new agent has.
-- - `shared`: the organisation's own account, with everything the organisation granted it. Every agent had it
--   until today, so the ones that exist keep it until an owner says otherwise.
-- - `own`: an account of this agent's alone, for what the others must not read (the billing data of a company,
--   its payroll). Made by the engine when an owner asks for its address, never one per agent by default: the
--   environment's tenants project holds a limited number.
-- An owner sets it from the agent's Herramientas or by approving its main agent's proposal (settings.ts, rule 6).

alter table public.agents
  add column google_access text not null default 'shared' check (google_access in ('off', 'shared', 'own'));
alter table public.agents alter column google_access set default 'off';

-- As cloud_accounts: only the engine reads or writes it (service role), so nobody points an agent at another's account.
create table public.agent_cloud_accounts (
  agent_id uuid primary key references public.agents (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null unique check (email ~ '^agt-[0-9a-f]{24}@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$'),
  unique_id text not null check (unique_id ~ '^[0-9]{10,30}$'),
  created_at timestamptz not null default now()
);

alter table public.agent_cloud_accounts enable row level security;
revoke all on public.agent_cloud_accounts from anon, authenticated;

create function public.set_agent_google(target_agent uuid, access text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.agents%rowtype;
begin
  select * into target from public.agents a where a.id = target_agent;
  if not found or not public.is_owner(target.org_id) then
    raise exception 'only an owner chooses an agent''s Google Cloud' using errcode = '42501';
  end if;
  if access is null or access not in ('off', 'shared', 'own') then
    raise exception 'access must be off, shared or own' using errcode = '22023';
  end if;
  if access <> 'off' and target.runner <> 'ghostaff' and not target.is_main then
    raise exception 'only an agent on its own runner gets Google Cloud' using errcode = '22023';
  end if;
  update public.agents set google_access = access where id = target_agent;
end;
$$;

revoke execute on function public.set_agent_google(uuid, text) from public, anon;
grant execute on function public.set_agent_google(uuid, text) to authenticated;
