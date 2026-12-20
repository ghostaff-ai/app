-- A monthly credit on an API key, lost unused at its renewal (own-harness.md, «The Claude Team plan's API credit»;
-- Álvaro, 2026-12-20): how much a month and when it renews. With it the engine spends the key at the month's
-- pace (chatStore.ts orderAccounts, spareCredit.ts creditSpareOf) instead of leaving it for last.

alter table public.connections
  add column credit_usd numeric(10, 2) check (credit_usd > 0 and credit_usd <= 100000),
  add column credit_renews_at timestamptz,
  add constraint connections_credit_whole check ((credit_usd is null) = (credit_renews_at is null));

-- Only an owner says a key carries a credit; null clears it. Only an Anthropic key: the only maker that grants one today.
create function public.set_ai_credit(target uuid, usd numeric, renews_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  maker text;
begin
  select c.org_id, c.provider into org, maker from public.connections c where c.id = target and c.kind = 'ai';
  -- Not found reads the same as not an owner: never reveal another organisation's ids.
  if org is null or not public.is_owner(org) then
    raise exception 'only an owner says what credit an AI account carries' using errcode = '42501';
  end if;
  if maker <> 'anthropic' then
    raise exception 'only an Anthropic key carries a monthly credit' using errcode = '22023';
  end if;
  if (usd is null) <> (renews_at is null) then
    raise exception 'a credit needs both its amount and when it renews' using errcode = '22023';
  end if;
  if usd is not null and (usd <= 0 or usd > 100000) then
    raise exception 'a credit is more than 0 and at most 100000 dollars' using errcode = '22023';
  end if;
  update public.connections set credit_usd = usd, credit_renews_at = renews_at, updated_at = now() where id = target;
end;
$$;

revoke execute on function public.set_ai_credit(uuid, numeric, timestamptz) from public, anon;
grant execute on function public.set_ai_credit(uuid, numeric, timestamptz) to authenticated;

-- What a key cost since a moment, by our own count (ai_usage.cost_usd): for the engine, with the service role.
create function public.ai_credit_spent(target uuid, since timestamptz)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.cost_usd), 0) from public.ai_usage u where u.connection_id = target and u.at >= since;
$$;

revoke execute on function public.ai_credit_spent(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_credit_spent(uuid, timestamptz) to service_role;
