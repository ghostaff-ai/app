-- Taking back the permission for the AI (docs/plans/ongoing/public-release.md, «Taking it back»; Apple 5.1.1(ii)).
--
-- The row stays, with version 0: every installed app reads any version below its own as «not agreed» and asks again. When
-- they had agreed and when they took it back are both kept. From then on nothing of theirs reaches an AI from any
-- device: their WhatsApp and Instagram are unlinked, and the database takes no message of theirs.

alter table public.ai_consents
  add column withdrawn_at timestamptz,
  drop constraint ai_consents_version_check,
  add constraint ai_consents_version_check check (version between 0 and 1000),
  add constraint ai_consents_withdrawn_check check ((version = 0) = (withdrawn_at is not null));

/** The signed-in person agrees to `agreed_version` of the words. Again, or an older one, keeps the first date. */
create or replace function public.agree_to_ai(agreed_version integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A tool signed in as the person doesn't speak for them here.
  if auth.uid() is null or auth.jwt() ? 'client_id' then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if agreed_version is null or agreed_version < 1 then
    raise exception 'not a version of the words' using errcode = '23514';
  end if;
  insert into public.ai_consents as c (user_id, version) values (auth.uid(), agreed_version)
  on conflict (user_id) do update set version = excluded.version, agreed_at = now(), withdrawn_at = null
  where c.version < excluded.version;
end;
$$;

/** Whether a person took their permission back. Not the same as never having been asked, which stops nothing. */
create function public.took_back_ai_consent(person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.ai_consents c where c.user_id = person and c.version = 0);
$$;

/** The signed-in person takes their permission back. Again, it keeps the day they first did. */
create function public.withdraw_ai_consent()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or auth.jwt() ? 'client_id' then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into public.ai_consents as c (user_id, version, withdrawn_at) values (me, 0, now())
  on conflict (user_id) do update set version = 0, withdrawn_at = now()
  where c.version > 0;

  delete from public.channel_links l where l.user_id = me;
  delete from public.channel_link_codes l where l.user_id = me;
  -- A comment of theirs not passed on to its agent yet never will be: its answer ends as an overdue one does.
  update public.episode_comments w set state = 'failed', body = 'No he podido contestar.', finished_at = now()
  from public.episode_comments c
  where c.id = w.answers and c.author_user = me and w.state = 'working' and w.passed is null;
end;
$$;

/**
 * No message of somebody who took their permission back, however it comes: another device of theirs still open, the
 * share sheet, a file or a voice note through the engine. A chat somebody imports with their old words is history.
 */
create function public.refuse_without_ai_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.took_back_ai_consent(new.author_user) then
    raise exception 'they took back their permission for the AI' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger messages_refuse_without_ai_consent before insert on public.messages
  for each row when (new.author_kind = 'person' and new.author_user is not null and new.import_key is null)
  execute function public.refuse_without_ai_consent();

revoke execute on function public.took_back_ai_consent(uuid) from public, anon, authenticated;
revoke execute on function public.refuse_without_ai_consent() from public, anon, authenticated;
revoke execute on function public.withdraw_ai_consent() from public, anon;
grant execute on function public.withdraw_ai_consent() to authenticated;
