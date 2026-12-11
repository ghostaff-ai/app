-- A Trade Republic login in progress (migration 20261211200000_login_attempts.sql): one per organisation, a hold
-- for the check in progress, and, like every connect in progress, nothing the app can read or write.
begin;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

-- What the engine writes, as the service role.
insert into public.connection_attempts (state, org_id, user_id, provider, code_verifier, return_to) values
  (repeat('a', 43), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'traderepublic', repeat('v', 43), '/empresa/conexiones/traderepublic'),
  (repeat('g', 43), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'google', repeat('v', 43), 'ghostaff://conexiones');

select throws_ok(
  $$ insert into public.connection_attempts (state, org_id, user_id, provider, code_verifier, return_to)
     values (repeat('b', 43), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'traderepublic', repeat('v', 43), '/empresa/conexiones/traderepublic') $$,
  '23505', null, 'one Trade Republic login in flight per organisation, whoever starts the second');
select lives_ok(
  $$ insert into public.connection_attempts (state, org_id, user_id, provider, code_verifier, return_to) values
     (repeat('c', 43), '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'traderepublic', repeat('v', 43), '/empresa/conexiones/traderepublic'),
     (repeat('h', 43), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'google', repeat('v', 43), 'ghostaff://conexiones') $$,
  '... while another organisation has its own, and other sign-ins stay as many as there are');

update public.connection_attempts set checking_until = now() + interval '45 seconds'
  where state = repeat('a', 43) and (checking_until is null or checking_until < now());
select isnt((select checking_until from public.connection_attempts where state = repeat('a', 43)), null, 'a check holds the login');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select * from public.connection_attempts $$, '42501', null, 'an owner cannot read her organisation''s login in progress');
select throws_ok(
  $$ update public.connection_attempts set checking_until = null $$,
  '42501', null, '... nor release its hold from the app');

reset role;
select is((select count(*) from public.connection_attempts where provider = 'traderepublic'), 2::bigint, 'the logins in progress are still there');

select * from finish();
rollback;
