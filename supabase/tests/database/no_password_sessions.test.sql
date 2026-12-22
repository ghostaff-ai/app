-- A session is opened with the emailed code, Google or Apple, never with a password.
begin;
select plan(4);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'ana@example.com');
insert into auth.sessions (id, user_id) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a');

select throws_ok(
  $$ insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
     values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', now(), now(), 'password') $$,
  '42501', null, 'a password opens no session');
select lives_ok(
  $$ insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
     values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', now(), now(), 'otp') $$,
  'the emailed code does');
select lives_ok(
  $$ insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
     values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', now(), now(), 'oauth') $$,
  'and so do Google and Apple');
select throws_ok(
  $$ update auth.mfa_amr_claims set authentication_method = 'password' where session_id = '00000000-0000-0000-0000-0000000000a1' and authentication_method = 'otp' $$,
  '42501', null, 'nor does one become a password''s');

select * from finish();
rollback;
