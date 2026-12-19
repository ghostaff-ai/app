-- «Cuéntanos tu empresa» on ghostaff.ai (Jaime, 2026-12-19): a company that wants Ghostaff says what it does, what
-- takes its time and how to reach it, and the founders hear it from Dirección in their own space, Ghostaff.
--
-- - leads: what each visitor sent, for the organisation the engine's LEADS_ORG names. Only the engine reads it. It is
--   a person's contact details, kept for sales: a row goes after 180 days (forget_old_leads, on the engine's tick).
-- - receive_lead: the engine's, for POST /leads (apps/engine/src/leads.ts). Keeps the lead and posts it in the main
--   agent's chat at level te_necesita, so whoever follows Dirección is pushed: someone has to answer.
-- - forget_old_leads: the 180 days.

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The form's language: its answers are its labels, in that language.
  lang text not null check (lang in ('es', 'en')),
  sector text check (length(sector) between 1 and 80),
  sector_other text check (length(sector_other) between 1 and 80),
  size text check (length(size) between 1 and 40),
  pains text[] not null default '{}' check (cardinality(pains) <= 10),
  pains_text text check (length(pains_text) between 1 and 1500),
  name text not null check (length(name) between 1 and 120),
  company text check (length(company) between 1 and 120),
  email text check (length(email) between 3 and 200),
  phone text check (length(phone) between 1 and 40),
  channel text check (length(channel) between 1 and 20),
  created_at timestamptz not null default now(),
  constraint leads_reachable check (email is not null or phone is not null)
);

create index leads_org on public.leads (org_id);
create index leads_created on public.leads (created_at);

-- The engine's: people read the lead in Dirección's chat.
alter table public.leads enable row level security;
revoke all on public.leads from anon, authenticated;

/**
 * Keeps a lead sent from ghostaff.ai and posts `words` (the engine's summary of it) in the organisation's main agent's
 * chat, asking for a person. The lead's id. Refused (P0002) when the organisation has no main agent: a lead nobody
 * would hear of is not kept.
 */
create function public.receive_lead(
  target_org uuid,
  lead_lang text,
  sector text,
  sector_other text,
  size text,
  pains text[],
  pains_text text,
  contact_name text,
  company text,
  email text,
  phone text,
  channel text,
  words text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  kept uuid;
begin
  if words is null or length(trim(words)) not between 1 and 4000 then
    raise exception 'a lead is told in 1 to 4000 characters' using errcode = '22023';
  end if;

  -- One transaction with the message: a lead is kept only if someone was told.
  insert into public.leads (org_id, lang, sector, sector_other, size, pains, pains_text, name, company, email, phone, channel)
  values (target_org, lead_lang, sector, sector_other, size, coalesce(pains, '{}'), pains_text, contact_name, company, email, phone, channel)
  returning id into kept;

  -- The level is ours: one written in the visitor's words is taken out.
  if public.notify_owners(
    target_org,
    trim(regexp_replace(words, '</?(nivel|aviso)>', '', 'gi')) || E'\n\n<nivel>te_necesita</nivel>'
  ) = 0 then
    raise exception 'this organisation has no main agent to hear of the lead' using errcode = 'P0002';
  end if;
  return kept;
end;
$$;

/** Deletes the leads older than 180 days; how many. */
create function public.forget_old_leads()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (delete from public.leads l where l.created_at < now() - interval '180 days' returning 1)
  select count(*)::integer from gone;
$$;

revoke execute on function public.receive_lead(uuid, text, text, text, text, text[], text, text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.forget_old_leads() from public, anon, authenticated;
grant execute on function public.receive_lead(uuid, text, text, text, text, text[], text, text, text, text, text, text, text) to service_role;
grant execute on function public.forget_old_leads() to service_role;
