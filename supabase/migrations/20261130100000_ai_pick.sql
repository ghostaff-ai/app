-- How an organisation's AI accounts are picked (multiple-ai-accounts.md, decision 2
-- as amended by Álvaro on 2026-11-30): `order`, the owner's order, moving on only
-- on a failure or a limit; or `most_left`, the Claude subscription that would lose
-- the most of its weekly use at its reset first. An owner changes it in Conexiones,
-- or by asking Secretaría, which an owner then approves (agent-settings.md).
-- Every member reads it with the organisation's row; nobody writes the table.

alter table public.organizations
  add column ai_pick text not null default 'order' check (ai_pick in ('order', 'most_left'));

/** Sets how the organisation's AI accounts are picked; only its owner. */
create function public.set_ai_pick(target_org uuid, pick text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner(target_org) then
    raise exception 'only an owner chooses how the AI accounts are picked' using errcode = '42501';
  end if;
  if pick is null or pick not in ('order', 'most_left') then
    raise exception 'pick is order or most_left' using errcode = '22023';
  end if;
  update public.organizations set ai_pick = pick where id = target_org;
end;
$$;

revoke execute on function public.set_ai_pick(uuid, text) from public, anon;
grant execute on function public.set_ai_pick(uuid, text) to authenticated;
