-- Bank connections (docs/plans/ongoing/personal-finance.md): `banco` over PSD2,
-- `traderepublic` by login, `myinvestor` from its mails; and the allow-list of
-- preview connectors an organisation may see, which only the service role writes.
begin;
select plan(16);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'ana@example.com');
insert into public.organizations (id, slug, name) values ('10000000-0000-0000-0000-000000000001', 'yo', 'Yo');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana');

select is((select preview_connectors from public.organizations where slug = 'yo'), '{}'::text[], 'an organisation lists no preview connector by default');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select preview_connectors from public.organizations where slug = 'yo'), '{}'::text[], 'a member reads their organisation''s list');
-- No update policy: the statement matches no row, whatever the column.
update public.organizations set preview_connectors = '{banco}' where slug = 'yo';
select is((select preview_connectors from public.organizations where slug = 'yo'), '{}'::text[], 'a member cannot change it');
reset role;

-- Positive control: the service role (the engine) does write it.
select lives_ok($$ update public.organizations set preview_connectors = '{banco}' where slug = 'yo' $$, 'the service role can change it');
select is((select preview_connectors from public.organizations where slug = 'yo'), '{banco}'::text[], '... and it sticks');
update public.organizations set preview_connectors = '{}' where slug = 'yo';

insert into public.connections (org_id, kind, provider, method, hint, connected_by_name) values
  ('10000000-0000-0000-0000-000000000001', 'account', 'banco', 'psd2', 'CaixaBank', 'Ana');
select is((select account_key from public.connections where hint = 'CaixaBank'), 'banco:caixabank', 'a bank is keyed by its name');
select lives_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'banco', 'psd2', 'Revolut', 'Ana') $$,
  'a second bank of the same organisation coexists');
select throws_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'correo', 'psd2', 'a@b.es', 'Ana') $$,
  '23514', null, 'PSD2 is only for a bank');
select throws_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'banco', 'oauth', 'BBVA', 'Ana') $$,
  '23514', null, 'a bank is only read over PSD2');

insert into public.connections (org_id, kind, provider, method, hint, connected_by_name) values
  ('10000000-0000-0000-0000-000000000001', 'account', 'myinvestor', 'mail', 'MyInvestor', 'Ana');
select throws_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'myinvestor', 'mail', 'MyInvestor 2', 'Ana') $$,
  '23505', null, 'one MyInvestor per organisation');
select throws_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'myinvestor', 'login', 'MyInvestor', 'Ana') $$,
  '23514', null, 'MyInvestor is only read from its mails');
select throws_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'traderepublic', 'oauth', 'Trade Republic', 'Ana') $$,
  '23514', null, 'Trade Republic is only read by login');
select lives_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'traderepublic', 'login', 'Trade Republic', 'Ana') $$,
  'Trade Republic connects by login');

select throws_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'correo', 'mail', 'a@b.es', 'Ana') $$,
  '23514', null, 'the mail method is only for MyInvestor');
select throws_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'banco', 'login', 'BBVA', 'Ana') $$,
  '23514', null, 'the login method is only for Trade Republic');
select throws_ok(
  $$ insert into public.connections (org_id, kind, provider, method, hint, connected_by_name)
     values ('10000000-0000-0000-0000-000000000001', 'account', 'traderepublic', 'mail', 'TR2', 'Ana') $$,
  '23514', null, '... and mail only for MyInvestor, not for Trade Republic');

select * from finish();
rollback;
