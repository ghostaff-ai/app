-- Calls from a person's own tools (20261214500000_outside_tool_calls.sql): only the engine writes and reads them.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'otc-ordago', 'Órdago'),
  ('10000000-0000-0000-0000-000000000002', 'otc-taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

set local role service_role;
insert into public.outside_tool_calls (org_id, user_id, client_id, tool) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'claude-code', 'correo_buscar');
select is((select count(*)::int from public.outside_tool_calls), 1, 'the engine notes a call');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select count(*) from public.outside_tool_calls $$, '42501', null, 'not even the person who made it reads it yet');
select throws_ok($$ insert into public.outside_tool_calls (org_id, user_id, client_id, tool) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'x', 'y') $$, '42501', null, 'nor writes one');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select count(*) from public.outside_tool_calls $$, '42501', null, 'nor another organisation''s owner');

set local role anon;
select throws_ok($$ select count(*) from public.outside_tool_calls $$, '42501', null, 'nor anyone signed out');

select * from finish();
rollback;
