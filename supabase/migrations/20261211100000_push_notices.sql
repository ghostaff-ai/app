-- The engine's notices (personal-finance.md): a push that tells one person something in an organisation needs
-- them, with where a tap goes; the first is a bank's consent about to expire («Tu permiso con CaixaBank caduca el
-- 12 de marzo…», opening /empresa/conexiones/banco). Not a decision: nothing to answer, something to do.
--
-- Told once: `collapse_id` is the notice's key (`bank-expiry:<connection>:<day>`), and the outbox keeps one notice
-- per person and key, so the minute tick can ask again and again. Queued only through queue_notice, which checks the
-- person's switches (wants_push: paused, or the company off) and that they are still a member.

alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in ('reply', 'daily', 'notice'));
alter table public.push_outbox add constraint push_outbox_notice_check
  check (kind <> 'notice' or (org_id is not null and collapse_id is not null));

create unique index push_outbox_one_notice on public.push_outbox (user_id, collapse_id) where kind = 'notice';

/** Queues a notice unless the person has it already, switched the organisation's pushes off, or is not a member; true when queued now. */
create function public.queue_notice(person uuid, target_org uuid, push_title text, push_body text, push_data jsonb, notice_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if notice_key is null or length(notice_key) not between 1 and 64 then
    raise exception 'a notice needs a key of 1 to 64 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = person)
     or not public.wants_push(person, target_org, null, 'notice') then
    return false;
  end if;
  insert into public.push_outbox (user_id, org_id, kind, title, body, data, collapse_id)
  values (person, target_org, 'notice', push_title, push_body, push_data, notice_key)
  on conflict (user_id, collapse_id) where kind = 'notice' do nothing;
  return found;
end;
$$;

revoke execute on function public.queue_notice(uuid, uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.queue_notice(uuid, uuid, text, text, jsonb, text) to service_role;
