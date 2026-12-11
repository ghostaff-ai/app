-- The queue of bank and broker secrets whose row went (migration 20261211300000_connection_secret_orphans.sql):
-- a bank's, Trade Republic's or a login in progress's row deleted queues its secret, an organisation deleted whole
-- queues them all, the ones in use are never due, and nobody in the app reads, empties or asks the queue.
begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');

-- What the engine writes, as the service role.
insert into public.connections (org_id, kind, provider, method, hint, connected_by_name) values
  ('10000000-0000-0000-0000-000000000001', 'account', 'banco', 'psd2', 'CaixaBank', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', 'account', 'banco', 'psd2', 'Revolut', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', 'account', 'traderepublic', 'login', 'Trade Republic', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', 'account', 'myinvestor', 'mail', 'MyInvestor', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', 'account', 'banco', 'psd2', 'imagin', 'Carla'),
  ('10000000-0000-0000-0000-000000000002', 'account', 'traderepublic', 'login', 'Trade Republic', 'Carla');
insert into public.connection_attempts (state, org_id, user_id, provider, code_verifier, return_to) values
  (repeat('a', 43), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'traderepublic', repeat('v', 43), '/empresa/conexiones/traderepublic'),
  (repeat('g', 43), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'google', repeat('v', 43), 'ghostaff://conexiones'),
  (repeat('c', 43), '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'traderepublic', repeat('v', 43), '/empresa/conexiones/traderepublic');

-- Nobody in the app touches the queue.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select count(*) from public.connection_secret_orphans $$, '42501', null, 'an owner cannot read the queue of secrets');
select throws_ok($$ insert into public.connection_secret_orphans (org_id, kind, key) values ('10000000-0000-0000-0000-000000000002', 'bank', 'imagin') $$,
  '42501', null, '... nor queue another organisation''s bank secret for removal');
select throws_ok($$ select * from public.connection_secret_orphans_due(10, now()) $$, '42501', null, '... nor ask which secrets are due');
reset role;

-- A bank, Trade Republic and a login in progress removed: each queues its secret, by what the vault names it after.
delete from public.connections where hint = 'CaixaBank';
delete from public.connections where org_id = '10000000-0000-0000-0000-000000000001' and provider = 'traderepublic';
delete from public.connections where provider = 'myinvestor';
delete from public.connection_attempts where state in (repeat('a', 43), repeat('g', 43));
select results_eq(
  $$ select kind, key from public.connection_secret_orphans where org_id = '10000000-0000-0000-0000-000000000001' order by kind, key $$,
  $$ values ('bank'::text, 'CaixaBank'::text), ('login', 'traderepublic'), ('login-pending', repeat('a', 43)) $$,
  'a bank, a broker and a login in progress queue their secret; a mail source and an OAuth sign-in, with none, queue nothing');
select throws_ok($$ insert into public.connection_secret_orphans (org_id, kind, key) values ('10000000-0000-0000-0000-000000000001', 'mail', 'x') $$,
  '23514', null, 'only a bank, a login or a login in progress is queued');

select is_empty($$ select * from public.connection_secret_orphans_due(10, now() - interval '1 minute') $$,
  'one queued after the time asked for is not due yet');
select results_eq(
  $$ select kind, key from public.connection_secret_orphans_due(10, now() + interval '1 second') $$,
  $$ values ('bank'::text, 'CaixaBank'::text), ('login', 'traderepublic'), ('login-pending', repeat('a', 43)) $$,
  'nothing leads to them any more, so they are due');
select results_eq(
  $$ select kind, key from public.connection_secret_orphans_due(1, now() + interval '1 second') $$,
  $$ values ('bank'::text, 'CaixaBank'::text) $$,
  'no more than asked for, oldest first');

-- Connected again meanwhile (the bank by its name in another case, Trade Republic, a login in progress with the
-- same state): in use, so never due, and forgotten.
insert into public.connections (org_id, kind, provider, method, hint, connected_by_name) values
  ('10000000-0000-0000-0000-000000000001', 'account', 'banco', 'psd2', ' caixabank ', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', 'account', 'traderepublic', 'login', 'Trade Republic', 'Ana');
insert into public.connection_attempts (state, org_id, user_id, provider, code_verifier, return_to) values
  (repeat('a', 43), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'traderepublic', repeat('v', 43), '/empresa/conexiones/traderepublic');
select is_empty($$ select * from public.connection_secret_orphans_due(10, now() + interval '1 second') $$,
  'a secret its row leads to again is never due');
select is((select count(*)::integer from public.connection_secret_orphans), 0, '... and is forgotten');

-- The engine queues a secret before it writes it: its organisation's row of the same bank in another
-- organisation does not make it in use.
insert into public.connection_secret_orphans (org_id, kind, key) values ('10000000-0000-0000-0000-000000000001', 'bank', 'imagin');
select results_eq(
  $$ select kind, key from public.connection_secret_orphans_due(10, now() + interval '1 second') $$,
  $$ values ('bank'::text, 'imagin'::text) $$,
  'another organisation''s bank of the same name keeps no secret of this one');

-- The workshop deleted whole: its bank, its broker and its login in progress all queued, and the queue outlives it.
delete from public.organizations where id = '10000000-0000-0000-0000-000000000002';
select results_eq(
  $$ select kind, key from public.connection_secret_orphans where org_id = '10000000-0000-0000-0000-000000000002' order by kind, key $$,
  $$ values ('bank'::text, 'imagin'::text), ('login', 'traderepublic'), ('login-pending', repeat('c', 43)) $$,
  'an organisation deleted whole queues every secret its rows led to');
select is((select count(*)::integer from public.connection_secret_orphans_due(10, now() + interval '1 second')), 4,
  '... all due, with the one queued before');

select * from finish();
rollback;
