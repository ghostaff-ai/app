-- Everything an organisation has, in one ZIP (docs/plans/ongoing/leave-and-export.md, slice 2; Álvaro 2026-12-23):
-- an owner asks for a link, which lasts 7 days, and the engine writes the ZIP as it is downloaded
-- (apps/engine/src/export.ts). Nothing of it is stored, so there is no second copy of an organisation to look after or
-- to delete. The link works while whoever asked is still an owner; asking again replaces their earlier one.

create table public.export_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid not null references auth.users (id) on delete cascade,
  -- sha-256 of the link's token: the link itself is shown once and kept nowhere.
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  -- A download under way: one at a time per link, so a link opened twenty times doesn't read everything twenty times.
  busy_until timestamptz,
  last_used_at timestamptz,
  unique (org_id, person_id)
);

-- The engine's alone.
alter table public.export_links enable row level security;
revoke all on public.export_links from anon, authenticated;

/** A new link for an owner, in place of their last one. Returns its token, once. */
create function public.create_export_link(target_org uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  plain text;
begin
  if target_org is null or not public.is_owner(target_org) then
    raise exception 'only an owner exports the organisation' using errcode = '42501';
  end if;
  plain := 'gex_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.export_links (org_id, person_id, token_hash)
  values (target_org, auth.uid(), encode(sha256(convert_to(plain, 'UTF8')), 'hex'))
  on conflict (org_id, person_id) do update
    set token_hash = excluded.token_hash, created_at = now(), expires_at = now() + interval '7 days', last_used_at = null;
  return plain;
end;
$$;

revoke execute on function public.create_export_link(uuid) from public, anon;
grant execute on function public.create_export_link(uuid) to authenticated;

/**
 * Opens a link by its token's hash, for the engine: `outcome` is `ok` (and the link is busy for `seconds`), `busy`, or
 * `gone` (no such link, past its days, or whoever asked is no longer an owner there). In one statement, so two
 * openings at once never both get `ok`.
 */
create function public.open_export_link(hash text, seconds integer)
returns table (outcome text, link_id uuid, org_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.export_links;
begin
  select * into l from public.export_links x where x.token_hash = hash for update;
  if not found or l.expires_at <= now()
     or not exists (select 1 from public.memberships m where m.org_id = l.org_id and m.user_id = l.person_id and m.role = 'owner') then
    return query select 'gone', null::uuid, null::uuid;
    return;
  end if;
  if l.busy_until > now() then
    return query select 'busy', null::uuid, null::uuid;
    return;
  end if;
  update public.export_links x set busy_until = now() + make_interval(secs => seconds), last_used_at = now() where x.id = l.id;
  return query select 'ok', l.id, l.org_id;
end;
$$;

revoke execute on function public.open_export_link(text, integer) from public, anon, authenticated;
grant execute on function public.open_export_link(text, integer) to service_role;

/**
 * An organisation's files in every bucket, by the folder that says whose they are, `after` the last one read. For the
 * engine alone: what it exports, and what it deletes when the organisation closes.
 */
create function public.organisation_objects(target_org uuid, after_bucket text default '', after_name text default '', max_rows integer default 500)
returns table (bucket_id text, name text, size bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name, coalesce((o.metadata ->> 'size')::bigint, 0)
  from storage.objects o
  where target_org is not null
    and ((o.bucket_id in ('documents', 'voice-notes', 'run-transcripts') and starts_with(o.name, target_org::text || '/'))
         or (o.bucket_id = 'avatars' and starts_with(o.name, 'orgs/' || target_org::text || '/')))
    and (o.bucket_id, o.name) > (after_bucket, after_name)
  order by o.bucket_id, o.name
  limit least(greatest(max_rows, 1), 1000);
$$;

revoke execute on function public.organisation_objects(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.organisation_objects(uuid, text, text, integer) to service_role;
