-- A company's name and logo, changed by an owner (Álvaro, 2026-11-28): from
-- Empresa → «Nombre y logo», or by asking Secretaría, which an owner then
-- approves (agent-settings.md). A personal space keeps its name and its
-- person icon. The logo sits in the private bucket `avatars`, beside the
-- profile photos, at orgs/<org>/<file>; the engine writes it (the app writes no
-- storage), and every member of the organisation sees it.

alter table public.organizations add column logo_path text;

/** Renames a company; only its owner. */
create function public.rename_organization(target uuid, new_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner(target) then
    raise exception 'only an owner renames the organisation' using errcode = '42501';
  end if;
  if (select kind from public.organizations where id = target) <> 'company' then
    raise exception 'a personal space keeps its name' using errcode = '22023';
  end if;
  if nullif(trim(new_name), '') is null or length(trim(new_name)) > 120 then
    raise exception 'a name is required' using errcode = '22023';
  end if;
  update public.organizations set name = trim(new_name) where id = target;
end;
$$;

revoke execute on function public.rename_organization(uuid, text) from public, anon;
grant execute on function public.rename_organization(uuid, text) to authenticated;

/**
 * Points a company at its new logo (null: none, its initial again) and returns
 * the one it had, for the engine to remove. Only its owner, and only a file
 * the engine stored in the company's own folder.
 */
create function public.set_organization_logo(target uuid, new_path text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  before text;
begin
  if not public.is_owner(target) then
    raise exception 'only an owner changes the logo' using errcode = '42501';
  end if;
  if (select kind from public.organizations where id = target) <> 'company' then
    raise exception 'a personal space has no logo' using errcode = '22023';
  end if;
  if new_path is not null and (
    new_path !~ ('^orgs/' || target::text || '/[A-Za-z0-9._-]+$')
    or not exists (select 1 from storage.objects where bucket_id = 'avatars' and name = new_path)
  ) then
    raise exception 'not a logo of this organisation' using errcode = '22023';
  end if;
  select logo_path into before from public.organizations where id = target for update;
  update public.organizations set logo_path = new_path where id = target;
  return before;
end;
$$;

revoke execute on function public.set_organization_logo(uuid, text) from public, anon;
grant execute on function public.set_organization_logo(uuid, text) to authenticated;

/**
 * Whether the signed-in person may see the image at `object_name`: a profile
 * photo, `<user>/<file>`, their own or someone's they share an organisation
 * with; or a logo, `orgs/<org>/<file>`, of an organisation they are in.
 */
create or replace function public.can_see_avatar(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]+$'
      then split_part(object_name, '/', 1)::uuid = auth.uid()
           or public.share_an_organisation(auth.uid(), split_part(object_name, '/', 1)::uuid)
    when object_name ~ '^orgs/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]+$'
      then public.is_member(split_part(object_name, '/', 2)::uuid)
    else false
  end;
$$;
