-- Ghostaff has no passwords: people sign in with the emailed code, Google or Apple, and a session is opened no other
-- way. Each session records how it was opened, in the same transaction, so refusing that record refuses the session.
create function public.refuse_password_session() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Ghostaff has no passwords: sign in with the emailed code, Google or Apple' using errcode = '42501';
end;
$$;
revoke all on function public.refuse_password_session() from public, anon, authenticated;

create trigger refuse_password_session
before insert or update on auth.mfa_amr_claims
for each row when (new.authentication_method = 'password')
execute function public.refuse_password_session();

-- Any opened so far ends.
delete from auth.sessions s
where exists (select 1 from auth.mfa_amr_claims c where c.session_id = s.id and c.authentication_method = 'password');
